'use client';

import type { WorkspaceTabKey } from './types';

type NavItem = {
  key: WorkspaceTabKey;
  label: string;
  badge?: number;
  badgeTone?: 'neutral' | 'warn' | 'danger';
};

type NavGroup = {
  key: string;
  label: string;
  items: NavItem[];
  placeholders?: string[];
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
  const groups: NavGroup[] = [
    {
      key: 'operasional',
      label: 'Operasional Gudang',
      items: [
        { key: 'stok', label: 'Kontrol Stok' },
        { key: 'inbound', label: 'Inbound & QC' },
        {
          key: 'outbound',
          label: 'Outbound DO',
          badge: counts?.activeDo && counts.activeDo > 0 ? counts.activeDo : undefined,
          badgeTone: 'warn',
        },
        {
          key: 'opname',
          label: 'Stock Opname',
          badge: counts?.openOpname && counts.openOpname > 0 ? counts.openOpname : undefined,
          badgeTone: 'danger',
        },
        { key: 'procurement', label: 'Pengajuan Order' },
      ],
    },
    {
      key: 'admin',
      label: 'Administrasi & Laporan (Slot Persiapan)',
      items: [],
      placeholders: ['Master Data & Cut-Over', 'Transfer Antar Gudang', 'Pusat Laporan'],
    },
  ];

  return (
    <div style={{ marginTop: 14, display: 'grid', gap: 10 }}>
      {groups.map((group) => (
        <section key={group.key} className="wms-card" style={{ padding: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, fontWeight: 800, color: '#64748b', letterSpacing: 0.4, textTransform: 'uppercase' }}>
              {group.label}
            </span>
            {group.key === 'admin' && (
              <span className="wms-badge" style={{ background: '#f8fafc', color: '#64748b', borderColor: '#e2e8f0' }}>
                Segera Hadir
              </span>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              gap: 8,
              overflowX: 'auto',
              overflowY: 'hidden',
              WebkitOverflowScrolling: 'touch',
              paddingBottom: 2,
              scrollbarWidth: 'thin',
            }}
          >
            {group.items.map((item) => {
              const isActive = active === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onChange(item.key)}
                  style={{
                    minHeight: 42,
                    padding: '9px 12px',
                    borderRadius: 10,
                    border: `1px solid ${isActive ? accentColor : '#d1d5db'}`,
                    background: isActive ? '#fff' : '#fff',
                    color: isActive ? accentColor : '#374151',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    boxShadow: isActive ? `inset 0 -2px 0 ${accentColor}` : 'none',
                    flex: '0 0 auto',
                  }}
                >
                  <span>{item.label}</span>
                  {typeof item.badge === 'number' && (
                    <span
                      style={{
                        minWidth: 20,
                        height: 20,
                        padding: '0 6px',
                        borderRadius: 999,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 11,
                        fontWeight: 800,
                        background: item.badgeTone === 'danger' ? '#fef2f2' : item.badgeTone === 'warn' ? '#fff7ed' : '#f1f5f9',
                        color: item.badgeTone === 'danger' ? '#b91c1c' : item.badgeTone === 'warn' ? '#c2410c' : '#475569',
                        border: `1px solid ${item.badgeTone === 'danger' ? '#fecaca' : item.badgeTone === 'warn' ? '#fed7aa' : '#e2e8f0'}`,
                      }}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}

            {group.placeholders?.map((label) => (
              <span
                key={label}
                aria-disabled="true"
                style={{
                  minHeight: 42,
                  padding: '9px 12px',
                  borderRadius: 10,
                  border: '1px dashed #cbd5e1',
                  background: '#f8fafc',
                  color: '#94a3b8',
                  fontSize: 13,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  flex: '0 0 auto',
                }}
                title="Modul ini akan tersedia pada tahap berikutnya"
              >
                {label}
                <span style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8' }}>Segera Hadir</span>
              </span>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
