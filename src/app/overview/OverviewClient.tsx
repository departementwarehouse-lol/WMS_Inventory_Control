'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

type EntityMetrics = {
  totalPo: number;
  onProgress: number;
  done: number;
  persenSelesai: number;
  onTimeDo: number;
  delayDo: number;
  persenOnTime: number;
};

type TrendItem = {
  month: number;
  label: string;
  epic: number;
  gea: number;
  total: number;
};

type DelayItem = {
  entitas: 'CV. EPIC' | 'PT. GEA';
  entityKey: 'epic' | 'gea';
  noDo: string;
  namaOutlet: string;
  tanggalOrder: string;
  leadTimeHari: number | null;
  selisihHari: number;
  status: string;
};

type OverviewResponse = {
  ok: boolean;
  error?: string;
  period?: { year: number; month: number };
  epic?: EntityMetrics;
  gea?: EntityMetrics;
  combined?: EntityMetrics;
  monthlyTrend?: TrendItem[];
  delayList?: DelayItem[];
};

const EPIC_COLOR = '#EA580C';
const GEA_COLOR = '#1D4ED8';

const MONTHS = [
  { value: 1, label: 'Januari' },
  { value: 2, label: 'Februari' },
  { value: 3, label: 'Maret' },
  { value: 4, label: 'April' },
  { value: 5, label: 'Mei' },
  { value: 6, label: 'Juni' },
  { value: 7, label: 'Juli' },
  { value: 8, label: 'Agustus' },
  { value: 9, label: 'September' },
  { value: 10, label: 'Oktober' },
  { value: 11, label: 'November' },
  { value: 12, label: 'Desember' },
];

function getWitaNow(): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  const now = new Date();
  return {
    year: Number.isFinite(year) ? year : now.getFullYear(),
    month: Number.isFinite(month) ? month : now.getMonth() + 1,
  };
}

function emptyMetrics(): EntityMetrics {
  return { totalPo: 0, onProgress: 0, done: 0, persenSelesai: 0, onTimeDo: 0, delayDo: 0, persenOnTime: 0 };
}

type OverviewUser = { id: number; username: string; namaLengkap: string; role: string; warehouseScope?: string };

export default function OverviewClient({
  user,
}: {
  user: OverviewUser;
}) {
  const router = useRouter();
  const initial = useMemo(() => getWitaNow(), []);
  const [year, setYear] = useState<number>(initial.year);
  const [month, setMonth] = useState<number>(initial.month);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<OverviewResponse | null>(null);

  const years = useMemo(() => {
    const base = initial.year;
    return [base - 1, base, base + 1];
  }, [initial.year]);

  const load = useCallback(async (y: number, m: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/overview?year=${y}&month=${m}`, { cache: 'no-store' });
      const json = (await res.json()) as OverviewResponse;
      if (res.status === 401) {
        router.replace('/login');
        return;
      }
      if (!res.ok || !json.ok) {
        setError(json.error || 'Gagal memuat data overview.');
        setData(null);
        return;
      }
      setData(json);
    } catch {
      setError('Tidak dapat terhubung ke server.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load(year, month);
  }, [load, year, month]);

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      router.replace('/login');
      router.refresh();
    }
  }

  const epic = data?.epic ?? emptyMetrics();
  const gea = data?.gea ?? emptyMetrics();
  const combined = data?.combined ?? emptyMetrics();
  const trend = data?.monthlyTrend ?? [];
  const delays = data?.delayList ?? [];
  const scope = String(user.warehouseScope || 'ALL').toUpperCase();
  const canEpic = scope === 'ALL' || scope === 'EPIC';
  const canGea = scope === 'ALL' || scope === 'GEA';
  const canManageUsers = ['SPV', 'SUPERVISOR', 'HOD'].includes(String(user.role || '').toUpperCase());

  return (
    <main style={{ maxWidth: 1280, margin: '0 auto', padding: '20px 16px 40px' }}>
      <header style={headerStyle}>
        <div>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: '#6b7280', letterSpacing: 0.4 }}>
            WMS INVENTORY CONTROL
          </p>
          <h1 style={{ margin: '4px 0 6px', fontSize: 28, lineHeight: 1.2, color: '#111827' }}>
            Executive Overview
          </h1>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={entityBadge(EPIC_COLOR)}>CV. EPIC</span>
            <span style={entityBadge(GEA_COLOR)}>PT. GEA</span>
            <span style={{ fontSize: 13, color: '#4b5563' }}>
              Login: <strong>{user.namaLengkap || user.username}</strong> ({user.role})
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <label style={controlLabel}>
            Tahun
            <select value={year} onChange={(e) => setYear(Number(e.target.value))} style={selectStyle}>
              {years.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </label>
          <label style={controlLabel}>
            Bulan
            <select value={month} onChange={(e) => setMonth(Number(e.target.value))} style={selectStyle}>
              {MONTHS.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
          </label>
          <button onClick={() => void load(year, month)} style={buttonSecondary} disabled={loading}>
            {loading ? 'Memuat...' : 'Refresh Live'}
          </button>
          <button onClick={() => void handleLogout()} style={buttonGhost}>
            Logout
          </button>
        </div>
      </header>

      <nav style={navStyle}>
        <a href="/" style={navLink}>Portal</a>
        <a href="/overview" style={navLinkActive}>Overview</a>
        {canEpic ? <a href="/epic" style={navLink}>CV. EPIC</a> : <span style={navLinkDisabled} title="Akses terbatas">CV. EPIC (terkunci)</span>}
        {canGea ? <a href="/gea" style={navLink}>PT. GEA</a> : <span style={navLinkDisabled} title="Akses terbatas">PT. GEA (terkunci)</span>}
        <a href="/hr-watchlist" style={navLink}>HR Watchlist</a>
        {canManageUsers && <a href="/users" style={navLink}>Kelola User</a>}
      </nav>

      {error && (
        <div style={errorBox}>
          {error}
        </div>
      )}

      <section style={{ marginTop: 16 }}>
        <h2 style={sectionTitle}>Ringkasan Gabungan ({MONTHS.find((m) => m.value === month)?.label} {year})</h2>
        <div style={kpiGrid}>
          <KpiCard label="Total PO" value={combined.totalPo} accent="#111827" />
          <KpiCard label="On Progress" value={combined.onProgress} accent="#B45309" />
          <KpiCard label="Done" value={combined.done} accent="#047857" />
          <KpiCard label="% Selesai" value={`${combined.persenSelesai}%`} accent="#111827" />
        </div>
      </section>

      <section style={{ marginTop: 18 }}>
        <h2 style={sectionTitle}>Perbandingan 2 Gudang</h2>
        <div style={entityGrid}>
          <EntityCard title="CV. EPIC" color={EPIC_COLOR} metrics={epic} />
          <EntityCard title="PT. GEA" color={GEA_COLOR} metrics={gea} />
        </div>
      </section>

      <section style={{ marginTop: 18, ...panelStyle }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <h2 style={{ ...sectionTitle, margin: 0 }}>Tren DO Unik Bulanan (Jan–Des {year})</h2>
          <div style={{ display: 'flex', gap: 12, fontSize: 12, color: '#374151' }}>
            <span><span style={legendDot(EPIC_COLOR)} />CV. EPIC</span>
            <span><span style={legendDot(GEA_COLOR)} />PT. GEA</span>
          </div>
        </div>
        <div style={{ marginTop: 14 }}>
          <MonthlyBarChart data={trend} />
        </div>
      </section>

      <section style={{ marginTop: 18, ...panelStyle }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'baseline' }}>
          <h2 style={{ ...sectionTitle, margin: 0 }}>DO Delay / Perlu Perhatian</h2>
          <span style={{ fontSize: 12, color: '#6b7280' }}>Maks. 10 DO, bulan aktif (keterlambatan tertinggi)</span>
        </div>
        <div style={{ overflowX: 'auto', marginTop: 12 }}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={thStyle}>Entitas</th>
                <th style={thStyle}>No. DO</th>
                <th style={thStyle}>Outlet</th>
                <th style={thStyle}>Keterlambatan</th>
                <th style={thStyle}>Status</th>
              </tr>
            </thead>
            <tbody>
              {delays.length === 0 ? (
                <tr>
                  <td style={tdStyle} colSpan={5}>
                    <span style={{ color: '#6b7280' }}>Tidak ada DO delay pada periode ini.</span>
                  </td>
                </tr>
              ) : (
                delays.map((d) => (
                  <tr key={`${d.entityKey}-${d.noDo}`}>
                    <td style={tdStyle}>
                      <span style={{ color: d.entityKey === 'epic' ? EPIC_COLOR : GEA_COLOR, fontWeight: 700 }}>
                        {d.entitas}
                      </span>
                    </td>
                    <td style={tdStyle}>{d.noDo}</td>
                    <td style={tdStyle}>{d.namaOutlet}</td>
                    <td style={{ ...tdStyle, color: '#B91C1C', fontWeight: 600 }}>
                      +{d.selisihHari} hari
                    </td>
                    <td style={tdStyle}>{d.status || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

function KpiCard({ label, value, accent }: { label: string; value: number | string; accent: string }) {
  return (
    <div style={{ ...panelStyle, padding: 16 }}>
      <div style={{ fontSize: 12, color: '#6b7280', fontWeight: 600 }}>{label}</div>
      <div style={{ marginTop: 6, fontSize: 28, fontWeight: 800, color: accent, lineHeight: 1.1 }}>{value}</div>
    </div>
  );
}

function EntityCard({ title, color, metrics }: { title: string; color: string; metrics: EntityMetrics }) {
  return (
    <div style={{ ...panelStyle, borderTop: `4px solid ${color}` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontSize: 18, color }}>{title}</h3>
        <span style={{ fontSize: 12, color: '#6b7280' }}>Bulan aktif</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginTop: 14 }}>
        <Metric label="Total PO" value={metrics.totalPo} />
        <Metric label="On Progress" value={metrics.onProgress} />
        <Metric label="Done" value={metrics.done} />
        <Metric label="% Selesai" value={`${metrics.persenSelesai}%`} />
        <Metric label="On Time" value={metrics.onTimeDo} />
        <Metric label="Delay" value={metrics.delayDo} valueColor={metrics.delayDo > 0 ? '#B91C1C' : '#111827'} />
      </div>
      <div style={{ marginTop: 12, fontSize: 12, color: '#6b7280' }}>
        On-time rate: <strong style={{ color: '#111827' }}>{metrics.persenOnTime}%</strong>
      </div>
    </div>
  );
}

function Metric({ label, value, valueColor }: { label: string; value: number | string; valueColor?: string }) {
  return (
    <div style={{ padding: '10px 0', borderTop: '1px solid #f3f4f6' }}>
      <div style={{ fontSize: 12, color: '#6b7280' }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: valueColor || '#111827' }}>{value}</div>
    </div>
  );
}

function MonthlyBarChart({ data }: { data: TrendItem[] }) {
  const max = Math.max(1, ...data.flatMap((d) => [d.epic, d.gea]));
  const chartHeight = 180;
  const barAreaHeight = 140;
  const barWidth = 14;
  const groupGap = 16;

  // SVG width calculation: 12 groups
  const groupWidth = barWidth * 2 + 8;
  const width = data.length * groupWidth + (data.length - 1) * groupGap + 24;

  return (
    <div style={{ overflowX: 'auto' }}>
      <svg width={Math.max(width, 640)} height={chartHeight} role="img" aria-label="Grafik perbandingan DO bulanan EPIC vs GEA">
        {data.map((d, i) => {
          const x = 12 + i * (groupWidth + groupGap);
          const epicH = Math.round((d.epic / max) * barAreaHeight);
          const geaH = Math.round((d.gea / max) * barAreaHeight);
          const epicY = 20 + (barAreaHeight - epicH);
          const geaY = 20 + (barAreaHeight - geaH);
          return (
            <g key={d.month}>
              <rect x={x} y={epicY} width={barWidth} height={epicH} rx={3} fill={EPIC_COLOR} />
              <rect x={x + barWidth + 8} y={geaY} width={barWidth} height={geaH} rx={3} fill={GEA_COLOR} />
              <text x={x + barWidth + 4} y={chartHeight - 2} textAnchor="middle" fontSize="11" fill="#6b7280">
                {d.label}
              </text>
              {d.epic > 0 && (
                <text x={x + barWidth / 2} y={epicY - 4} textAnchor="middle" fontSize="9" fill="#9A3412">
                  {d.epic}
                </text>
              )}
              {d.gea > 0 && (
                <text x={x + barWidth + 8 + barWidth / 2} y={geaY - 4} textAnchor="middle" fontSize="9" fill="#1E40AF">
                  {d.gea}
                </text>
              )}
            </g>
          );
        })}
        {/* baseline */}
        <line x1="0" y1={20 + barAreaHeight} x2={Math.max(width, 640)} y2={20 + barAreaHeight} stroke="#e5e7eb" />
      </svg>
    </div>
  );
}

function entityBadge(color: string): React.CSSProperties {
  return {
    display: 'inline-block',
    padding: '3px 10px',
    borderRadius: 999,
    border: `1px solid ${color}`,
    color,
    fontSize: 12,
    fontWeight: 700,
    background: '#fff',
  };
}

function legendDot(color: string): React.CSSProperties {
  return {
    display: 'inline-block',
    width: 10,
    height: 10,
    borderRadius: 2,
    background: color,
    marginRight: 6,
    verticalAlign: 'middle',
  };
}

const headerStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: 16,
  flexWrap: 'wrap',
  alignItems: 'flex-start',
  padding: '18px 20px',
  background: '#ffffff',
  border: '1px solid #e5e7eb',
  borderRadius: 12,
};

const navStyle: React.CSSProperties = {
  display: 'flex',
  gap: 8,
  flexWrap: 'wrap',
  marginTop: 12,
};

const navLink: React.CSSProperties = {
  display: 'inline-block',
  padding: '8px 12px',
  borderRadius: 8,
  border: '1px solid #d1d5db',
  background: '#fff',
  color: '#374151',
  textDecoration: 'none',
  fontSize: 13,
  fontWeight: 600,
};

const navLinkActive: React.CSSProperties = {
  ...navLink,
  border: '1px solid #111827',
  color: '#111827',
};

const navLinkDisabled: React.CSSProperties = {
  ...navLink,
  color: '#9ca3af',
  border: '1px solid #e5e7eb',
  background: '#f9fafb',
  cursor: 'not-allowed',
};

const panelStyle: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid #e5e7eb',
  borderRadius: 12,
  padding: 16,
};

const sectionTitle: React.CSSProperties = {
  margin: '0 0 10px',
  fontSize: 16,
  color: '#111827',
};

const kpiGrid: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
  gap: 12,
};

const entityGrid: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
  gap: 12,
};

const controlLabel: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  fontSize: 12,
  color: '#4b5563',
  fontWeight: 600,
};

const selectStyle: React.CSSProperties = {
  padding: '9px 10px',
  borderRadius: 8,
  border: '1px solid #d1d5db',
  background: '#fff',
  fontSize: 13,
  color: '#111827',
  minWidth: 110,
};

const buttonSecondary: React.CSSProperties = {
  padding: '10px 14px',
  borderRadius: 8,
  border: '1px solid #111827',
  background: '#111827',
  color: '#fff',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
  alignSelf: 'flex-end',
};

const buttonGhost: React.CSSProperties = {
  padding: '10px 14px',
  borderRadius: 8,
  border: '1px solid #d1d5db',
  background: '#fff',
  color: '#374151',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
  alignSelf: 'flex-end',
};

const tableStyle: React.CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 13,
};

const thStyle: React.CSSProperties = {
  textAlign: 'left',
  padding: '10px 8px',
  borderBottom: '1px solid #d1d5db',
  color: '#374151',
  fontWeight: 700,
  whiteSpace: 'nowrap',
};

const tdStyle: React.CSSProperties = {
  padding: '10px 8px',
  borderBottom: '1px solid #f3f4f6',
  color: '#111827',
  verticalAlign: 'top',
};

const errorBox: React.CSSProperties = {
  marginTop: 12,
  padding: '10px 12px',
  borderRadius: 8,
  background: '#fef2f2',
  border: '1px solid #fecaca',
  color: '#b91c1c',
  fontSize: 13,
};
