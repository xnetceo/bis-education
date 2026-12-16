import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Check } from 'lucide-react';

/**
 * Tactile Scrambled-Word Sentence Builder ("Construct" exercise)
 * Used inside Battle Arena and Unit Practice — zero glow, crisp tactile tiles.
 */
export default function StudentConstructExercise({
  prompt = "So'zlarni to'g'ri tartibda joylashtiring",
  scrambledWords = [],
  disabled = false,
  isDark = false,
  submitLabel = 'Tekshirish',
  onSubmit,
}) {
  const tokens = useMemo(
    () =>
      (Array.isArray(scrambledWords) ? scrambledWords : []).map((word, idx) => ({
        id: `tok-${idx}-${word}`,
        word: String(word),
      })),
    [scrambledWords]
  );

  const [selectedIds, setSelectedIds] = useState([]);

  useEffect(() => {
    setSelectedIds([]);
  }, [tokens]);

  const selectedTokens = useMemo(
    () => selectedIds.map((id) => tokens.find((t) => t.id === id)).filter(Boolean),
    [selectedIds, tokens]
  );

  const availableTokens = useMemo(
    () => tokens.filter((t) => !selectedIds.includes(t.id)),
    [tokens, selectedIds]
  );

  const handlePickToken = (tokenId) => {
    if (disabled) return;
    setSelectedIds((prev) => (prev.includes(tokenId) ? prev : [...prev, tokenId]));
  };

  const handleRemoveToken = (tokenId) => {
    if (disabled) return;
    setSelectedIds((prev) => prev.filter((id) => id !== tokenId));
  };

  const handleReset = () => {
    if (disabled) return;
    setSelectedIds([]);
  };

  const handleConfirm = () => {
    if (disabled || selectedTokens.length === 0) return;
    const assembled = selectedTokens.map((t) => t.word).join(' ').trim();
    onSubmit?.(assembled);
  };

  const surfaceCls = isDark
    ? 'bg-[#0B1221] border-white/[0.1] text-slate-100'
    : 'bg-slate-50 border-slate-200 text-slate-900';

  const tileCls = isDark
    ? 'bg-[#141F36] border-white/[0.14] border-b-white/[0.22] text-slate-100 hover:bg-[#1B2A47]'
    : 'bg-white border-slate-200 border-b-slate-300 text-slate-900 hover:bg-slate-50';

  const placedTileCls = isDark
    ? 'bg-[#2563EB]/20 border-[#2563EB]/50 border-b-[#1D4ED8] text-blue-100'
    : 'bg-blue-50 border-blue-300 border-b-blue-400 text-blue-900';

  return (
    <div className="space-y-4" data-testid="student-construct-exercise">
      <div className="flex items-center justify-between gap-2">
        <p className={`text-sm font-medium ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
          {prompt}
        </p>
        {selectedIds.length > 0 && !disabled && (
          <button
            type="button"
            onClick={handleReset}
            className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              isDark
                ? 'border-white/[0.1] text-slate-300 hover:bg-white/[0.05]'
                : 'border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <RotateCcw size={13} strokeWidth={1.75} />
            <span>Tozalash</span>
          </button>
        )}
      </div>

      {/* Sentence Assembly Tray */}
      <div
        className={`min-h-[76px] rounded-2xl border-2 border-dashed p-3 flex flex-wrap items-center gap-2 transition-colors ${surfaceCls}`}
        data-testid="construct-answer-tray"
      >
        {selectedTokens.length === 0 ? (
          <span className={`text-xs font-medium px-1 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
            Pastdagi so&apos;z bloklarini ketma-ket bosing...
          </span>
        ) : (
          selectedTokens.map((tok) => (
            <button
              key={tok.id}
              type="button"
              disabled={disabled}
              onClick={() => handleRemoveToken(tok.id)}
              className={`px-3.5 py-2 rounded-xl border border-b-[3px] text-sm font-semibold transition-transform active:translate-y-[1px] disabled:opacity-70 ${placedTileCls}`}
            >
              {tok.word}
            </button>
          ))
        )}
      </div>

      {/* Word Bank */}
      <div className="flex flex-wrap gap-2" data-testid="construct-word-bank">
        {availableTokens.map((tok) => (
          <button
            key={tok.id}
            type="button"
            disabled={disabled}
            onClick={() => handlePickToken(tok.id)}
            className={`px-3.5 py-2 rounded-xl border border-b-[3px] text-sm font-semibold transition-transform active:translate-y-[1px] disabled:opacity-50 ${tileCls}`}
          >
            {tok.word}
          </button>
        ))}
      </div>

      {/* Tactile Confirm CTA */}
      <div className="pt-1">
        <button
          type="button"
          disabled={disabled || selectedTokens.length === 0}
          onClick={handleConfirm}
          data-testid="construct-submit-btn"
          className="w-full h-12 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] border-b-4 border-[#1E40AF] active:translate-y-[2px] active:border-b-2 disabled:opacity-45 disabled:active:translate-y-0 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-all"
        >
          <Check size={17} strokeWidth={2.2} />
          <span>{submitLabel}</span>
        </button>
      </div>
    </div>
  );
}
