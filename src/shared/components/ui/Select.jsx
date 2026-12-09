import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';

/**
 * Crisp matte Linear-style custom Select popover replacing native OS <select>.
 * Supports keyboard navigation (ArrowUp/Down/Home/End/Enter/Space/Escape),
 * automatic viewport-aware positioning via portal, and WCAG AA Light/Dark tokens.
 */
export default function Select({
  value,
  onChange,
  options = [],
  placeholder = 'Tanlang...',
  disabled = false,
  id,
  name,
  ariaLabel,
  className = '',
  triggerClassName = '',
  size = 'md',
  fullWidth = false,
  searchable = false,
  searchPlaceholder = 'Qidirish...',
  emptyText = 'Topilmadi',
  style,
}) {
  const generatedId = useId();
  const listboxId = `${id || generatedId}-listbox`;
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchRef = useRef(null);

  const normalizedOptions = useMemo(() => {
    return (Array.isArray(options) ? options : []).map((opt) => {
      if (typeof opt === 'string' || typeof opt === 'number') {
        return { value: String(opt), label: String(opt) };
      }
      return {
        value: opt?.value !== undefined && opt?.value !== null ? String(opt.value) : '',
        label: String(opt?.label ?? opt?.value ?? ''),
        description: opt?.description ? String(opt.description) : '',
        badge: opt?.badge ? String(opt.badge) : '',
        disabled: Boolean(opt?.disabled),
      };
    });
  }, [options]);

  const stringValue = value !== undefined && value !== null ? String(value) : '';
  const selectedOption = useMemo(
    () => normalizedOptions.find((o) => o.value === stringValue) || null,
    [normalizedOptions, stringValue]
  );

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuStyle, setMenuStyle] = useState(null);

  const enableSearch = searchable || normalizedOptions.length > 12;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return normalizedOptions;
    return normalizedOptions.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.description.toLowerCase().includes(q)
    );
  }, [normalizedOptions, query]);

  const computePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;
    const estimatedHeight = Math.min(280, Math.max(48, filteredOptions.length * 36 + (enableSearch ? 48 : 12)));
    const spaceBelow = viewportH - rect.bottom - 10;
    const openUpward = spaceBelow < estimatedHeight && rect.top > spaceBelow;
    const minWidth = Math.max(rect.width, 168);
    const maxAllowedW = Math.min(360, viewportW - 16);
    const width = Math.min(Math.max(minWidth, rect.width), maxAllowedW);
    let left = rect.left;
    if (left + width > viewportW - 8) {
      left = Math.max(8, viewportW - width - 8);
    }

    setMenuStyle({
      position: 'fixed',
      left: `${Math.round(left)}px`,
      width: `${Math.round(width)}px`,
      top: openUpward ? undefined : `${Math.round(rect.bottom + 6)}px`,
      bottom: openUpward ? `${Math.round(viewportH - rect.top + 6)}px` : undefined,
      zIndex: 9999,
    });
  };

  useEffect(() => {
    if (!open) return;
    computePosition();

    const idx = filteredOptions.findIndex((o) => o.value === stringValue && !o.disabled);
    setActiveIndex(idx >= 0 ? idx : Math.max(0, filteredOptions.findIndex((o) => !o.disabled)));

    if (enableSearch) {
      requestAnimationFrame(() => searchRef.current?.focus());
    }

    const handleOutside = (e) => {
      if (triggerRef.current?.contains(e.target)) return;
      if (menuRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const handleReposition = (e) => {
      if (menuRef.current && e?.target && menuRef.current.contains(e.target)) return;
      computePosition();
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open, filteredOptions.length, enableSearch]);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const handleSelect = (opt) => {
    if (!opt || opt.disabled) return;
    onChange?.(opt.value, opt);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const moveActive = (delta) => {
    if (!filteredOptions.length) return;
    let next = activeIndex;
    for (let i = 0; i < filteredOptions.length; i += 1) {
      next = (next + delta + filteredOptions.length) % filteredOptions.length;
      if (!filteredOptions[next].disabled) {
        setActiveIndex(next);
        break;
      }
    }
  };

  const handleTriggerKeyDown = (e) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        moveActive(e.key === 'ArrowDown' ? 1 : -1);
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (!open) {
        e.preventDefault();
        setOpen(true);
      } else if (filteredOptions[activeIndex]) {
        e.preventDefault();
        handleSelect(filteredOptions[activeIndex]);
      }
    } else if (e.key === 'Home' && open) {
      e.preventDefault();
      const first = filteredOptions.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIndex(first);
    } else if (e.key === 'End' && open) {
      e.preventDefault();
      for (let i = filteredOptions.length - 1; i >= 0; i -= 1) {
        if (!filteredOptions[i].disabled) {
          setActiveIndex(i);
          break;
        }
      }
    } else if (e.key === 'Tab' && open) {
      setOpen(false);
    }
  };

  return (
    <div
      className={`bis-select-root ${fullWidth ? 'is-full' : ''} ${className}`}
      style={style}
    >
      {name && <input type="hidden" name={name} value={stringValue} />}
      <button
        ref={triggerRef}
        type="button"
        id={id}
        role="combobox"
        aria-label={ariaLabel || placeholder}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        className={`bis-select-trigger is-${size} ${open ? 'is-open' : ''} ${triggerClassName}`}
      >
        <span className={`bis-select-value ${selectedOption ? '' : 'is-placeholder'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          size={15}
          strokeWidth={1.75}
          className={`bis-select-chevron ${open ? 'is-open' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open &&
        menuStyle &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            className="bis-select-popover"
            style={menuStyle}
          >
            {enableSearch && (
              <div className="bis-select-search">
                <Search size={13} strokeWidth={1.75} className="bis-select-search-icon" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      moveActive(1);
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      moveActive(-1);
                    } else if (e.key === 'Enter' && filteredOptions[activeIndex]) {
                      e.preventDefault();
                      handleSelect(filteredOptions[activeIndex]);
                    }
                  }}
                  placeholder={searchPlaceholder}
                  className="bis-select-search-input"
                />
              </div>
            )}
            <div className="bis-select-options">
              {filteredOptions.length === 0 ? (
                <div className="bis-select-empty">{emptyText}</div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === stringValue;
                  const isFocused = idx === activeIndex;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      onMouseEnter={() => !opt.disabled && setActiveIndex(idx)}
                      onClick={() => handleSelect(opt)}
                      className={`bis-select-option ${isSelected ? 'is-selected' : ''} ${
                        isFocused ? 'is-focused' : ''
                      } ${opt.disabled ? 'is-disabled' : ''}`}
                    >
                      <span className="bis-select-option-text">
                        <span className="bis-select-option-label">{opt.label}</span>
                        {opt.description && (
                          <span className="bis-select-option-desc">{opt.description}</span>
                        )}
                      </span>
                      {opt.badge && <span className="bis-select-option-badge">{opt.badge}</span>}
                      {isSelected && (
                        <Check
                          size={14}
                          strokeWidth={2}
                          className="bis-select-check"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
