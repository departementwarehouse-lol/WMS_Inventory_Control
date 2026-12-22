'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';

export type SearchableOption = {
  value: string;
  label: string;
  subLabel?: string;
  keywords?: string;
};

export default function SearchableSelect({
  value,
  onChange,
  onSelectOption,
  options,
  placeholder,
  disabled = false,
  required = false,
  name,
  allowManual = true,
  emptyText = 'Tidak ada hasil.',
  maxItems = 80,
}: {
  value: string;
  onChange: (value: string) => void;
  onSelectOption?: (option: SearchableOption | null) => void;
  options: SearchableOption[];
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  allowManual?: boolean;
  emptyText?: string;
  maxItems?: number;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [query, setQuery] = useState(value ?? '');

  // Keep input text in sync when parent value changes externally (e.g. form reset).
  useEffect(() => {
    setQuery(value ?? '');
  }, [value]);

  useEffect(() => {
    function onDocDown(e: MouseEvent) {
      if (!rootRef.current) return;
      if (!rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, []);

  const filtered = useMemo(() => {
    const q = String(query || '').trim().toLowerCase();
    const base = !q
      ? options
      : options.filter((opt) => {
          const hay = `${opt.value} ${opt.label} ${opt.subLabel || ''} ${opt.keywords || ''}`.toLowerCase();
          return hay.includes(q);
        });
    return base.slice(0, maxItems);
  }, [options, query, maxItems]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  function commitValue(next: string, selected: SearchableOption | null) {
    setQuery(next);
    onChange(next);
    onSelectOption?.(selected);
  }

  function selectOption(opt: SearchableOption) {
    commitValue(opt.value, opt);
    setOpen(false);
    inputRef.current?.focus();
  }

  function handleInputChange(next: string) {
    setQuery(next);
    if (allowManual) {
      onChange(next);
      // if manual text exactly matches an option value, emit selection
      const exact = options.find((o) => o.value.toLowerCase() === next.trim().toLowerCase()) || null;
      onSelectOption?.(exact);
    }
    if (!open) setOpen(true);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      e.preventDefault();
      return;
    }
    if (!open) {
      if (e.key === 'Escape') {
        (e.target as HTMLInputElement).blur();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, Math.max(filtered.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      if (filtered[activeIndex]) {
        e.preventDefault();
        selectOption(filtered[activeIndex]);
      } else {
        // allow manual submit/blur
        setOpen(false);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  }

  function clearValue() {
    commitValue('', null);
    setOpen(true);
    inputRef.current?.focus();
  }

  const showClear = !disabled && String(query || '').length > 0;

  return (
    <div ref={rootRef} style={{ position: 'relative', width: '100%' }}>
      <div style={{ position: 'relative' }}>
        <input
          ref={inputRef}
          id={id}
          name={name}
          className="wms-input"
          value={query}
          onChange={(e) => handleInputChange(e.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          required={required}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          style={{ paddingRight: showClear ? 38 : undefined, minHeight: 42 }}
        />
        {showClear && (
          <button
            type="button"
            aria-label="Hapus pilihan"
            onClick={clearValue}
            style={{
              position: 'absolute',
              right: 6,
              top: '50%',
              transform: 'translateY(-50%)',
              width: 28,
              height: 28,
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              background: 'var(--surface)',
              color: 'var(--text-subtle)',
              fontSize: 16,
              lineHeight: 1,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            ×
          </button>
        )}
      </div>

      {open && !disabled && (
        <div
          id={listId}
          role="listbox"
          style={{
            position: 'absolute',
            zIndex: 40,
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            maxHeight: 280,
            overflowY: 'auto',
            background: 'var(--surface-elevated)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 10,
            boxShadow: 'var(--shadow-md)',
            padding: 4,
          }}
        >
          {filtered.length === 0 ? (
            <div style={{ padding: '10px 10px', fontSize: 12, color: 'var(--text-subtle)' }}>{emptyText}</div>
          ) : (
            filtered.map((opt, idx) => {
              const active = idx === activeIndex;
              const selected = opt.value === value;
              return (
                <button
                  key={`${opt.value}-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={(e) => {
                    // prevent input blur before click
                    e.preventDefault();
                  }}
                  onClick={() => selectOption(opt)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    border: 'none',
                    background: active ? 'var(--surface-muted)' : 'var(--surface-elevated)',
                    padding: '9px 10px',
                    borderRadius: 8,
                    cursor: 'pointer',
                    display: 'block',
                  }}
                >
                  <div style={{ fontSize: 13, color: 'var(--text-main)', fontWeight: selected ? 700 : 600, lineHeight: 1.35 }}>
                    {opt.label}
                  </div>
                  {opt.subLabel ? (
                    <div style={{ marginTop: 2, fontSize: 11, color: 'var(--text-subtle)', lineHeight: 1.35 }}>{opt.subLabel}</div>
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
