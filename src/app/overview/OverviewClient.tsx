'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import AppShell from '@/components/AppShell';
import TablePagination, { paginate } from '@/components/ui/TablePagination';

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

const EPIC_COLOR = '#EA3A15';
const GEA_COLOR = '#0B419C';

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
  const [delayPage, setDelayPage] = useState(1);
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

  const epic = data?.epic ?? emptyMetrics();
  const gea = data?.gea ?? emptyMetrics();
  const combined = data?.combined ?? emptyMetrics();
  const trend = data?.monthlyTrend ?? [];
  const delays = data?.delayList ?? [];

  useEffect(() => { setDelayPage(1); }, [month, year, delays.length]);

  return (
    <AppShell
      user={user}
      activeModule="overview"
      pageTitle="Executive Overview"
      pageSubtitle="Ringkasan performa pengiriman lintas gudang (CV. EPIC & PT. GEA)."
    >

      <section className="wms-card" style={{ padding: 14, marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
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
        </div>
      </section>

      {error && (
        <div style={errorBox}>
          {error}
        </div>
      )}

      <section style={{ marginTop: 16 }}>
        <h2 style={sectionTitle}>Ringkasan Gabungan ({MONTHS.find((m) => m.value === month)?.label} {year})</h2>
        <div style={kpiGrid}>
          <KpiCard label="Total PO" value={combined.totalPo} accent="var(--text-main)" />
          <KpiCard label="On Progress" value={combined.onProgress} accent="#D97706" />
          <KpiCard label="Done" value={combined.done} accent="var(--success)" />
          <KpiCard label="% Selesai" value={`${combined.persenSelesai}%`} accent="var(--text-main)" />
        </div>
      </section>

      <section style={{ marginTop: 18 }}>
        <h2 style={sectionTitle}>Perbandingan 2 Gudang</h2>
        <div style={entityGrid}>
          <EntityCard logoSrc="/images/logo-epic.png" logoAlt="CV. EPIC" color={EPIC_COLOR} metrics={epic} />
          <EntityCard logoSrc="/images/logo-gea.png" logoAlt="PT. GEA" color={GEA_COLOR} metrics={gea} />
        </div>
      </section>

      <section style={{ marginTop: 18, ...panelStyle }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <h2 style={{ ...sectionTitle, margin: 0 }}>Tren DO Unik Bulanan (Jan–Des {year})</h2>
          <div style={{ display: 'flex', gap: 12, fontSize: 12, color: 'var(--text-muted)' }}>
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
          <span style={{ fontSize: 12, color: 'var(--text-subtle)' }}>Maks. 10 DO, bulan aktif (keterlambatan tertinggi)</span>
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
                    <span style={{ color: 'var(--text-subtle)' }}>Tidak ada DO delay pada periode ini.</span>
                  </td>
                </tr>
              ) : (
                paginate(delays, delayPage, 10).map((d) => (
                  <tr key={`${d.entityKey}-${d.noDo}`}>
                    <td style={tdStyle}>
                      <span style={{ color: d.entityKey === 'epic' ? EPIC_COLOR : GEA_COLOR, fontWeight: 700 }}>
                        {d.entitas}
                      </span>
                    </td>
                    <td style={tdStyle}>{d.noDo}</td>
                    <td style={tdStyle}>{d.namaOutlet}</td>
                    <td style={{ ...tdStyle, color: 'var(--danger)', fontWeight: 600 }}>
                      +{d.selisihHari} hari
                    </td>
                    <td style={tdStyle}>{d.status || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TablePagination total={delays.length} page={delayPage} pageSize={10} onPageChange={setDelayPage} />
      </section>
    </AppShell>
  );
}

function KpiCard({ label, value, accent }: { label: string; value: number | string; accent: string }) {
  return (
    <div style={{ ...panelStyle, padding: 16 }}>
      <div style={{ fontSize: 12, color: 'var(--text-subtle)', fontWeight: 600 }}>{label}</div>
      <div style={{ marginTop: 6, fontSize: 28, fontWeight: 800, color: accent, lineHeight: 1.1 }}>{value}</div>
    </div>
  );
}

function EntityCard({
  logoSrc,
  logoAlt,
  color,
  metrics,
}: {
  logoSrc: string;
  logoAlt: string;
  color: string;
  metrics: EntityMetrics;
}) {
  return (
    <div style={{ ...panelStyle, borderTop: `4px solid ${color}` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <img
          src={logoSrc}
          alt={logoAlt}
          style={{ height: 28, width: 'auto', objectFit: 'contain', display: 'block' }}
        />
        <span style={{ fontSize: 12, color: 'var(--text-subtle)' }}>Bulan aktif</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginTop: 14 }}>
        <Metric label="Total PO" value={metrics.totalPo} />
        <Metric label="On Progress" value={metrics.onProgress} />
        <Metric label="Done" value={metrics.done} />
        <Metric label="% Selesai" value={`${metrics.persenSelesai}%`} />
        <Metric label="On Time" value={metrics.onTimeDo} />
        <Metric label="Delay" value={metrics.delayDo} valueColor={metrics.delayDo > 0 ? 'var(--danger)' : 'var(--text-main)'} />
      </div>
      <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-subtle)' }}>
        On-time rate: <strong style={{ color: 'var(--text-main)' }}>{metrics.persenOnTime}%</strong>
      </div>
    </div>
  );
}

function Metric({ label, value, valueColor }: { label: string; value: number | string; valueColor?: string }) {
  return (
    <div style={{ padding: '10px 0', borderTop: '1px solid var(--surface-muted)' }}>
      <div style={{ fontSize: 12, color: 'var(--text-subtle)' }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: valueColor || 'var(--text-main)', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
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
              <text x={x + barWidth + 4} y={chartHeight - 2} textAnchor="middle" fontSize="11" fill="var(--text-subtle)">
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
        <line x1="0" y1={20 + barAreaHeight} x2={Math.max(width, 640)} y2={20 + barAreaHeight} stroke="var(--border-subtle)" />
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
    background: 'var(--surface)',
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
  background: 'var(--surface)',
  border: '1px solid var(--border-subtle)',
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
  border: '1px solid var(--border-strong)',
  background: 'var(--surface)',
  color: 'var(--text-muted)',
  textDecoration: 'none',
  fontSize: 13,
  fontWeight: 600,
};

const navLinkActive: React.CSSProperties = {
  ...navLink,
  border: '1px solid var(--text-main)',
  color: 'var(--text-main)',
};

const navLinkDisabled: React.CSSProperties = {
  ...navLink,
  color: 'var(--text-subtle)',
  border: '1px solid var(--border-subtle)',
  background: 'var(--surface-muted)',
  cursor: 'not-allowed',
};

const panelStyle: React.CSSProperties = {
  background: 'var(--surface)',
  border: '1px solid var(--border-subtle)',
  borderRadius: 12,
  padding: 16,
};

const sectionTitle: React.CSSProperties = {
  margin: '0 0 10px',
  fontSize: 16,
  color: 'var(--text-main)',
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
  color: 'var(--text-muted)',
  fontWeight: 600,
};

const selectStyle: React.CSSProperties = {
  padding: '9px 10px',
  borderRadius: 8,
  border: '1px solid var(--border-strong)',
  background: 'var(--surface)',
  fontSize: 13,
  color: 'var(--text-main)',
  minWidth: 110,
};

const buttonSecondary: React.CSSProperties = {
  padding: '10px 14px',
  borderRadius: 8,
  border: '1px solid var(--text-main)',
  background: 'var(--text-main)',
  color: 'var(--surface)',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
  alignSelf: 'flex-end',
};

const buttonGhost: React.CSSProperties = {
  padding: '10px 14px',
  borderRadius: 8,
  border: '1px solid var(--border-strong)',
  background: 'var(--surface)',
  color: 'var(--text-muted)',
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
  borderBottom: '1px solid var(--border-strong)',
  color: 'var(--text-muted)',
  fontWeight: 700,
  whiteSpace: 'nowrap',
};

const tdStyle: React.CSSProperties = {
  padding: '10px 8px',
  borderBottom: '1px solid var(--surface-muted)',
  color: 'var(--text-main)',
  verticalAlign: 'top',
};

const errorBox: React.CSSProperties = {
  marginTop: 12,
  padding: '10px 12px',
  borderRadius: 8,
  background: '#fef2f2',
  border: '1px solid #fecaca',
  color: 'var(--danger)',
  fontSize: 13,
};
