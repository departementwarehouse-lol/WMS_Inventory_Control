'use client';

import { useEffect, useRef, useState } from 'react';
import type { WorkspaceTabKey } from './types';

type NavItem = {
  key: WorkspaceTabKey;
  label: string;
  badge?: number;
  badgeTone?: 'neutral' | 'warn' | 'danger';
};

export default function WorkspaceNav({
  active,
  onChange,
  accentColor,
  counts,
}: {
  active: WorkspaceTabKey;
  onChange: (key: WorkspaceTabKey) => void;
  accentColor: string;
  counts?: { activeDo?: number; openOpname?: number };
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function onDocDown(e: MouseEvent) {
      if (!menuRef.current) return;
      if (!menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, []);

  const items: NavItem[] = [
    { key: 'dashboard', label: 'Dashboard Gudang' },
    { key: 'stok', label: 'Kontrol Stok' },
    { key: 'inbound', label: 'Inbound & QC' },
    { key: 'outbound', label: 'Outbound DO', badge: counts?.activeDo && counts.activeDo > 0 ? counts.activeDo : undefined, badgeTone: 'warn' },
    { key: 'opname', label: 'Stock Opname', badge: counts?.openOpname && counts.openOpname > 0 ? counts.openOpname : undefined, badgeTone: 'danger' },
    { key: 'procurement', label: 'Pengajuan Order' },
  ];

  const soonItems = [
    'Master Data & Cut-Over 2027',
    'Transfer Antar Gudang',
    'Pusat Laporan',
    'Import & Export Data (CSV)',
  ];

  return (
    <div
      style={{
        marginTop: 6,
        marginBottom: 14,
        borderBottom: '1px solid var(--border-subtle)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        gap: 12,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          gap: 2,
          overflowX: 'auto',
          overflowY: 'hidden',
          WebkitOverflowScrolling: 'touch',
          scrollbarWidth: 'thin',
          flex: 1,
          minWidth: 0,
        }}
      >
        {items.map((item) => {
          const isActive = active === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onChange(item.key)}
              style={{
                minHeight: 44,
                padding: '10px 14px',
                border: 'none',
                borderBottom: `2px solid ${isActive ? accentColor : 'transparent'}`,
                background: 'transparent',
                color: isActive ? accentColor : 'var(--text-subtle)',
                fontSize: 13,
                fontWeight: isActive ? 700 : 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                marginBottom: -1,
                flex: '0 0 auto',
              }}
            >
              <span>{item.label}</span>
              {typeof item.badge === 'number' && (
                <span
                  style={{
                    minWidth: 18,
                    height: 18,
                    padding: '0 5px',
                    borderRadius: 999,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 10,
                    fontWeight: 800,
                    background: item.badgeTone === 'danger' ? 'var(--danger-soft)' : item.badgeTone === 'warn' ? 'var(--warning-soft)' : 'var(--surface-muted)',
                    color: item.badgeTone === 'danger' ? 'var(--danger)' : item.badgeTone === 'warn' ? '#B45309' : 'var(--text-muted)',
                    border: `1px solid ${item.badgeTone === 'danger' ? '#FECACA' : item.badgeTone === 'warn' ? '#FDE68A' : 'var(--border-subtle)'}`,
                    lineHeight: 1,
                  }}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div ref={menuRef} style={{ position: 'relative', flex: '0 0 auto', paddingBottom: 4 }}>
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          className="wms-btn"
          style={{ minHeight: 36, padding: '7px 12px', fontSize: 13 }}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
        >
          Menu Lainnya <span style={{ fontSize: 10, marginLeft: 2 }}>▾</span>
        </button>

        {menuOpen && (
          <div
            role="menu"
            style={{
              position: 'absolute',
              right: 0,
              top: 'calc(100% + 6px)',
              width: 280,
              background: 'var(--surface-elevated)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              boxShadow: 'var(--shadow-md)',
              padding: 6,
              zIndex: 30,
            }}
          >
            <div style={{ padding: '8px 10px', fontSize: 11, fontWeight: 700, color: 'var(--text-subtle)', textTransform: 'uppercase', letterSpacing: 0.4 }}>
              Fitur Lanjutan
            </div>
            {soonItems.map((label) => (
              <div
                key={label}
                role="menuitem"
                aria-disabled="true"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '10px 10px',
                  borderRadius: 8,
                  color: 'var(--text-subtle)',
                  fontSize: 13,
                }}
              >
                <span>{label}</span>
                <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-subtle)', background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)', padding: '2px 6px', borderRadius: 999, whiteSpace: 'nowrap' }}>
                  Segera Hadir
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
