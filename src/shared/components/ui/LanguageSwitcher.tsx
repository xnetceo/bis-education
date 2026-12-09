import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import type { AppLanguage } from '../../i18n/translateEngine';

interface LanguageSwitcherProps {
  /** 'segmented' for Login & Cabinet; 'popover' for compact top header */
  variant?: 'segmented' | 'popover';
  onLanguageChange?: (next: AppLanguage) => void;
  className?: string;
}

export default function LanguageSwitcher({
  variant = 'popover',
  onLanguageChange,
  className = '',
}: LanguageSwitcherProps) {
  const { lang, setLang, languages, t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const handleSelect = (next: AppLanguage) => {
    setLang(next);
    if (typeof onLanguageChange === 'function') {
      onLanguageChange(next);
    }
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return undefined;
    const onDocDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (variant === 'segmented') {
    return (
      <div
        className={`bis-lang-segmented ${className}`}
        role="group"
        aria-label={t('Ilova tili')}
        data-no-translate="true"
        data-testid="language-switcher-segmented"
      >
        {languages.map((item) => {
          const active = lang === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`btn-lang-${item.id}`}
              aria-pressed={active}
              onClick={() => handleSelect(item.id)}
              className={`bis-lang-seg-btn ${active ? 'is-active' : ''}`}
              title={item.nativeLabel}
            >
              {item.shortLabel}
            </button>
          );
        })}
      </div>
    );
  }

  const current = languages.find((l) => l.id === lang) || languages[0];

  return (
    <div
      ref={rootRef}
      className={`bis-lang-popover-wrap ${className}`}
      data-no-translate="true"
    >
      <button
        type="button"
        id="btnHeaderLanguageSwitcher"
        data-testid="btn-header-language-switcher"
        className="bis-lang-trigger"
        onClick={() => setOpen((p) => !p)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('Ilova tili')}
        title={`${t('Ilova tili')}: ${current.nativeLabel}`}
      >
        <Globe size={15} strokeWidth={1.75} />
        <span className="bis-lang-trigger-code">{current.shortLabel}</span>
        <ChevronDown
          size={13}
          strokeWidth={1.75}
          style={{
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 140ms ease',
            opacity: 0.72,
          }}
        />
      </button>

      {open && (
        <div
          className="bis-lang-menu"
          role="listbox"
          aria-label={t('Ilova tili')}
          data-testid="header-language-menu"
        >
          {languages.map((item) => {
            const active = lang === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={active}
                data-testid={`btn-header-lang-${item.id}`}
                className={`bis-lang-option ${active ? 'is-active' : ''}`}
                onClick={() => handleSelect(item.id)}
              >
                <span className="bis-lang-option-code">{item.shortLabel}</span>
                <span className="bis-lang-option-label">{item.nativeLabel}</span>
                {active && <Check size={14} strokeWidth={2.2} className="bis-lang-option-check" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
