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
} from 'lucide-react';
import {
  BOOK_TYPES,
  getBookTypeMeta,
  normalizeEditableUnitPageRanges,
} from './lessonUploadUtils';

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

function createEmptyBookRow(defaultType = 'main_textbook') {
  return {
    id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    file: null,
    title: '',
    bookType: defaultType,
  };
}

export default function GroupScheduleAndBooksModal({
  open,
  onClose,
  activeGroup,
  currentUnit = 1,
  totalUnits = 12,
  groupBooks = [],
  unitKitsByBookId = {},
  onSaveScheduleAndQueueBooks,
  onSaveBookUnitKits,
  onDeleteBook,
}) {
  const [activeTab, setActiveTab] = useState('schedule_books'); // 'schedule_books' | 'unit_pages'

  const parsedTimes = parseTimeRange(activeGroup?.time);
  const [level, setLevel] = useState(activeGroup?.level || 'Pre-Intermediate B1');
  const [sched, setSched] = useState(activeGroup?.sched || 'odd');
  const [startTime, setStartTime] = useState(parsedTimes.startTime);
  const [endTime, setEndTime] = useState(parsedTimes.endTime);
  const [room, setRoom] = useState(activeGroup?.room || '1-xona');
  const [selectedUnitNum, setSelectedUnitNum] = useState(Number(currentUnit) || 1);

  // Multi-book rows for simultaneous upload
  const [bookRows, setBookRows] = useState([createEmptyBookRow('main_textbook')]);
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Unit & Page Range editor state
  const [selectedBookIdForUnits, setSelectedBookIdForUnits] = useState('');
  const [editUnitCount, setEditUnitCount] = useState(12);
  const [editableUnits, setEditableUnits] = useState([]);
  const [savingUnits, setSavingUnits] = useState(false);

  useEffect(() => {
    if (!open || !activeGroup) return;
    const t = parseTimeRange(activeGroup.time);
    setLevel(activeGroup.level || 'Pre-Intermediate B1');
    setSched(activeGroup.sched || 'odd');
    setStartTime(t.startTime);
    setEndTime(t.endTime);
    setRoom(activeGroup.room || '1-xona');
    setSelectedUnitNum(Number(currentUnit) || 1);
    setBookRows([createEmptyBookRow(groupBooks.length === 0 ? 'main_textbook' : 'vocabulary')]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeGroup?.id]);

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
        : Number(targetBook?.totalUnits || targetBook?.total_units || totalUnits || 12)) || 12;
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

  const handleSaveScheduleAndBooks = async (e) => {
    e.preventDefault();
    if (savingSchedule) return;
    setSavingSchedule(true);
    try {
      const validFilesToUpload = bookRows
        .filter((r) => r.file instanceof File)
        .map((r) => ({
          file: r.file,
          title: (r.title || r.file.name.replace(/\.[a-zA-Z0-9]+$/, '')).trim(),
          bookType: r.bookType || 'main_textbook',
        }));

      await onSaveScheduleAndQueueBooks({
        schedulePayload: {
          level,
          sched,
          startTime,
          endTime,
          room: room.trim() || '1-xona',
          currentUnit: Number(selectedUnitNum) || 1,
          unitCode: `Unit ${Number(selectedUnitNum) || 1}`,
        },
        booksToUpload: validFilesToUpload,
      });
      onClose();
    } finally {
      setSavingSchedule(false);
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

  const maxSelectableUnits = Math.max(12, Number(totalUnits) || 12, Number(selectedUnitNum) || 1);

  return (
    <div
      data-testid="group-schedule-books-modal"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9600,
        background: 'rgba(9, 13, 24, 0.72)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        className="card-box"
        style={{
          width: '100%',
          maxWidth: 740,
          maxHeight: '90vh',
          overflowY: 'auto',
          padding: 22,
          borderRadius: 18,
          border: '1px solid var(--border-color)',
          background: 'var(--bg-card)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            marginBottom: 14,
          }}
        >
          <div>
            <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text-main)' }}>
              Dars jadvali va kitoblar — {activeGroup?.name}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
              Guruh jadvali, bir nechta darslik kitoblar va har bir Unit betlar oralig&apos;i
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            style={{
              width: 32,
              height: 32,
              borderRadius: 9,
              border: '1px solid var(--border-color)',
              background: 'var(--bg-input)',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div
          style={{
            display: 'flex',
            gap: 8,
            marginBottom: 16,
            padding: 4,
            borderRadius: 11,
            background: 'var(--bg-input)',
            border: '1px solid var(--border-color)',
          }}
        >
          <button
            type="button"
            data-testid="tab-schedule-and-books"
            onClick={() => setActiveTab('schedule_books')}
            style={{
              flex: 1,
              height: 34,
              borderRadius: 8,
              border: 'none',
              background: activeTab === 'schedule_books' ? '#6366f1' : 'transparent',
              color: activeTab === 'schedule_books' ? '#fff' : 'var(--text-secondary)',
              fontSize: 12.5,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Calendar size={14} />
            <span>Jadval va kitob qo&apos;shish</span>
          </button>
          <button
            type="button"
            data-testid="tab-unit-page-ranges"
            onClick={() => setActiveTab('unit_pages')}
            style={{
              flex: 1,
              height: 34,
              borderRadius: 8,
              border: 'none',
              background: activeTab === 'unit_pages' ? '#6366f1' : 'transparent',
              color: activeTab === 'unit_pages' ? '#fff' : 'var(--text-secondary)',
              fontSize: 12.5,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Layers size={14} />
            <span>Unitlar va betlar ({groupBooks.length} ta kitob)</span>
          </button>
        </div>

        {activeTab === 'schedule_books' ? (
          <form onSubmit={handleSaveScheduleAndBooks} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Section 1: Group Schedule & Active Unit */}
            <div
              style={{
                padding: 14,
                borderRadius: 13,
                background: 'var(--bg-input)',
                border: '1px solid var(--border-color)',
              }}
            >
              <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--text-main)', marginBottom: 10 }}>
                1. Guruh darajasi, dars kunlari va joriy Unit
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: 12,
                }}
              >
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: 5 }}>
                    Daraja (Level)
                  </label>
                  <select
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                    className="form-input"
                    style={{ width: '100%', height: 40, padding: '0 10px', fontSize: 12.5, lineHeight: '38px' }}
                  >
                    {LEVEL_OPTIONS.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: 5 }}>
                    Dars kunlari
                  </label>
                  <select
                    value={sched}
                    onChange={(e) => setSched(e.target.value)}
                    className="form-input"
                    style={{ width: '100%', height: 40, padding: '0 10px', fontSize: 12.5, lineHeight: '38px' }}
                  >
                    {SCHED_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: 5 }}>
                    Joriy dars Unit (Jadval bo&apos;yicha)
                  </label>
                  <select
                    data-testid="modal-current-unit-select"
                    value={selectedUnitNum}
                    onChange={(e) => setSelectedUnitNum(Number(e.target.value) || 1)}
                    className="form-input"
                    style={{ width: '100%', height: 40, padding: '0 10px', fontSize: 12.5, fontWeight: 800, lineHeight: '38px' }}
                  >
                    {Array.from({ length: maxSelectableUnits }, (_, idx) => idx + 1).map((uNum) => (
                      <option key={uNum} value={uNum}>
                        Unit {uNum}
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ gridColumn: 'span 2', minWidth: 0 }}>
                  <label style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: 5 }}>
                    Boshlanish va tugash vaqti
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="form-input"
                      style={{ flex: 1, minWidth: 0, height: 40, padding: '0 10px', fontSize: 12.5 }}
                    />
                    <span style={{ color: 'var(--text-secondary)', fontWeight: 700 }}>–</span>
                    <input
                      type="time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      className="form-input"
                      style={{ flex: 1, minWidth: 0, height: 40, padding: '0 10px', fontSize: 12.5 }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: 5 }}>
                    Xona
                  </label>
                  <input
                    type="text"
                    value={room}
                    onChange={(e) => setRoom(e.target.value)}
                    placeholder="Masalan: 1-xona"
                    className="form-input"
                    style={{ width: '100%', height: 40, padding: '0 12px', fontSize: 12.5 }}
                  />
                </div>
              </div>
            </div>

            {/* Existing attached books list */}
            {groupBooks.length > 0 && (
              <div
                style={{
                  padding: 12,
                  borderRadius: 13,
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--text-secondary)', marginBottom: 8 }}>
                  Biriktirilgan guruh kitoblari ({groupBooks.length} ta)
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {groupBooks.map((b) => {
                    const meta = getBookTypeMeta(b.bookType || b.book_type);
                    return (
                      <div
                        key={b.id}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 7,
                          padding: '5px 10px',
                          borderRadius: 9,
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-color)',
                        }}
                      >
                        <BookOpen size={13} style={{ color: meta.color }} />
                        <span style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--text-main)' }}>
                          {b.title}
                        </span>
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 800,
                            padding: '1px 6px',
                            borderRadius: 5,
                            color: meta.color,
                            background: meta.bg,
                          }}
                        >
                          {meta.label}
                        </span>
                        {typeof onDeleteBook === 'function' && (
                          <button
                            type="button"
                            onClick={(ev) => onDeleteBook(b, ev)}
                            title="Kitobni o'chirish"
                            style={{
                              border: 'none',
                              background: 'transparent',
                              color: 'var(--text-secondary)',
                              cursor: 'pointer',
                              padding: 2,
                              display: 'inline-flex',
                            }}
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

            {/* Section 2: Multi-book upload rows (+ Kitob qo'shish) */}
            <div
              style={{
                padding: 14,
                borderRadius: 13,
                background: 'var(--bg-input)',
                border: '1px solid var(--border-color)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginBottom: 10,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--text-main)' }}>
                  2. Guruhga kitoblar qo&apos;shish (Asosiy darslik, So&apos;z yodlash, O&apos;qish, Mashqlar)
                </div>
                <button
                  type="button"
                  data-testid="add-another-book-row-btn"
                  onClick={handleAddBookRow}
                  style={{
                    height: 30,
                    padding: '0 11px',
                    borderRadius: 8,
                    border: '1px solid rgba(99,102,241,0.35)',
                    background: 'rgba(99,102,241,0.12)',
                    color: '#6366f1',
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <Plus size={13} />
                  <span>Yana kitob qo&apos;shish</span>
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {bookRows.map((row, idx) => (
                  <div
                    key={row.id}
                    data-testid={`book-upload-row-${idx}`}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1.2fr 1fr 0.95fr auto',
                      gap: 8,
                      alignItems: 'center',
                      padding: 10,
                      borderRadius: 10,
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    <div>
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 7,
                          height: 36,
                          padding: '0 10px',
                          borderRadius: 8,
                          border: '1px dashed rgba(99,102,241,0.45)',
                          background: 'rgba(99,102,241,0.06)',
                          cursor: 'pointer',
                          fontSize: 12,
                          fontWeight: 700,
                          color: row.file ? 'var(--text-main)' : '#6366f1',
                          overflow: 'hidden',
                        }}
                      >
                        <Upload size={13} style={{ flexShrink: 0 }} />
                        <span
                          style={{
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {row.file ? row.file.name : 'PDF / Hujjat / Rasm tanlash...'}
                        </span>
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx,.txt,.md,.png,.jpg,.jpeg,.webp"
                          onChange={(e) => handleRowFileChange(row.id, e.target.files?.[0] || null)}
                          style={{ display: 'none' }}
                        />
                      </label>
                    </div>

                    <input
                      type="text"
                      value={row.title}
                      onChange={(e) => handleRowFieldChange(row.id, 'title', e.target.value)}
                      placeholder="Kitob nomi (masalan: Laser A2+)"
                      className="form-input"
                      style={{ height: 38, padding: '0 10px', fontSize: 12.5 }}
                    />

                    <select
                      value={row.bookType}
                      onChange={(e) => handleRowFieldChange(row.id, 'bookType', e.target.value)}
                      className="form-input"
                      style={{ height: 38, padding: '0 10px', fontSize: 12, lineHeight: '36px' }}
                    >
                      {BOOK_TYPES.map((bt) => (
                        <option key={bt.id} value={bt.id}>
                          {bt.label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => handleRemoveBookRow(row.id)}
                      title="Qatorni olib tashlash"
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 8,
                        border: '1px solid var(--border-color)',
                        background: 'transparent',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Footer actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={onClose}
                className="btn btn-outline"
                style={{ height: 40, padding: '0 16px', borderRadius: 10 }}
              >
                Bekor qilish
              </button>
              <button
                type="submit"
                data-testid="save-schedule-and-books-btn"
                disabled={savingSchedule}
                style={{
                  height: 40,
                  padding: '0 20px',
                  borderRadius: 10,
                  border: 'none',
                  background: '#4F46E5',
                  color: '#ffffff',
                  fontSize: 13.5,
                  fontWeight: 800,
                  cursor: savingSchedule ? 'not-allowed' : 'pointer',
                  opacity: savingSchedule ? 0.6 : 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Check size={15} />
                <span>Saqlash</span>
              </button>
            </div>
          </form>
        ) : (
          /* Tab 2: Book Units & Exact Page Ranges Editor (page_start..page_end) */
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {groupBooks.length === 0 ? (
              <div
                style={{
                  padding: 24,
                  textAlign: 'center',
                  borderRadius: 12,
                  background: 'var(--bg-input)',
                  color: 'var(--text-secondary)',
                  fontSize: 13,
                }}
              >
                Avval guruhga kamida bitta kitob yuklang, so&apos;ng har bir Unit uchun aniq betlar oralig&apos;ini belgilashingiz mumkin.
              </div>
            ) : (
              <>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1.4fr 0.8fr',
                    gap: 10,
                    padding: 12,
                    borderRadius: 12,
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
                      Qaysi kitob Unitlarini tahrirlash
                    </label>
                    <select
                      value={selectedBookIdForUnits}
                      onChange={(e) => setSelectedBookIdForUnits(e.target.value)}
                      className="form-input"
                      style={{ width: '100%', height: 40, padding: '0 10px', fontSize: 12.5, fontWeight: 700, lineHeight: '38px' }}
                    >
                      {groupBooks.map((b) => {
                        const meta = getBookTypeMeta(b.bookType || b.book_type);
                        return (
                          <option key={b.id} value={b.id}>
                            {b.title} ({meta.label})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
                      Kitobdagi jami Unitlar soni
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={40}
                      data-testid="book-total-units-input"
                      value={editUnitCount}
                      onChange={(e) => handleApplyUnitCount(e.target.value)}
                      className="form-input"
                      style={{ width: '100%', height: 40, padding: '0 10px', fontSize: 13, fontWeight: 800 }}
                    />
                  </div>
                </div>

                <div
                  style={{
                    maxHeight: 330,
                    overflowY: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    paddingRight: 4,
                  }}
                >
                  {editableUnits.map((u) => (
                    <div
                      key={u.unit_number}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '76px 1fr 100px 100px',
                        gap: 8,
                        alignItems: 'center',
                        padding: '8px 10px',
                        borderRadius: 10,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      <span style={{ fontSize: 12.5, fontWeight: 800, color: '#6366f1' }}>
                        Unit {u.unit_number}
                      </span>
                      <input
                        type="text"
                        value={u.unit_title}
                        onChange={(e) => handleUnitRowEdit(u.unit_number, 'unit_title', e.target.value)}
                        placeholder={`Unit ${u.unit_number} mavzusi`}
                        className="form-input"
                        style={{ height: 34, padding: '0 10px', fontSize: 12.5 }}
                      />
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span style={{ fontSize: 10.5, color: 'var(--text-secondary)', fontWeight: 700 }}>Dan:</span>
                        <input
                          type="number"
                          min={1}
                          value={u.page_start}
                          onChange={(e) => handleUnitRowEdit(u.unit_number, 'page_start', e.target.value)}
                          className="form-input"
                          style={{ width: '100%', height: 34, padding: '0 8px', fontSize: 12 }}
                        />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span style={{ fontSize: 10.5, color: 'var(--text-secondary)', fontWeight: 700 }}>Gacha:</span>
                        <input
                          type="number"
                          min={u.page_start}
                          value={u.page_end}
                          onChange={(e) => handleUnitRowEdit(u.unit_number, 'page_end', e.target.value)}
                          className="form-input"
                          style={{ width: '100%', height: 34, padding: '0 8px', fontSize: 12 }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                  <button
                    type="button"
                    onClick={onClose}
                    className="btn btn-outline"
                    style={{ height: 40, padding: '0 16px', borderRadius: 10 }}
                  >
                    Yopish
                  </button>
                  <button
                    type="button"
                    data-testid="save-unit-page-ranges-btn"
                    disabled={savingUnits}
                    onClick={handleSaveUnitKitsSubmit}
                    style={{
                      height: 40,
                      padding: '0 20px',
                      borderRadius: 10,
                      border: 'none',
                      background: '#4F46E5',
                      color: '#ffffff',
                      fontSize: 13.5,
                      fontWeight: 800,
                      cursor: savingUnits ? 'not-allowed' : 'pointer',
                      opacity: savingUnits ? 0.6 : 1,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <Check size={15} />
                    <span>{savingUnits ? 'Saqlanmoqda...' : 'Unitlar va betlarni saqlash'}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
