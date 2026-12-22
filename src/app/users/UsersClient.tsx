'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import AppShell from '@/components/AppShell';
import DialogModal from '@/components/ui/DialogModal';
import { ToastBanner } from '@/components/ui/ToastBanner';
import TablePagination, { paginate } from '@/components/ui/TablePagination';
import ImportModal from '@/components/workspace/ImportModal';

type SessionUser = { id: number; username: string; namaLengkap: string; role: string; warehouseScope: string };
type UserRow = {
  id: number;
  username: string;
  namaLengkap: string;
  role: string;
  warehouseScope: string;
  aktif: boolean;
  createdAt: string;
};

const ROLE_OPTIONS = ['SPV', 'SUPERVISOR', 'STAFF', 'HOD', 'FINANCE', 'ACCOUNTING', 'TAX', 'SUPER_ADMIN', 'VIEWER'] as const;
const SCOPE_OPTIONS = [
  { value: 'ALL', label: 'ALL (EPIC + GEA)' },
  { value: 'EPIC', label: 'CV. EPIC' },
  { value: 'GEA', label: 'PT. GEA' },
] as const;

const EPIC = '#EA3A15';
const GEA = '#0B419C';

export default function UsersClient({ user }: { user: SessionUser }) {
  const router = useRouter();
  const [rows, setRows] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // create form
  const [username, setUsername] = useState('');
  const [namaLengkap, setNamaLengkap] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<(typeof ROLE_OPTIONS)[number]>('STAFF');
  const [warehouseScope, setWarehouseScope] = useState<'ALL' | 'EPIC' | 'GEA'>('ALL');

  // edit state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editNama, setEditNama] = useState('');
  const [editRole, setEditRole] = useState<(typeof ROLE_OPTIONS)[number]>('STAFF');
  const [editScope, setEditScope] = useState<'ALL' | 'EPIC' | 'GEA'>('ALL');
  const [editPassword, setEditPassword] = useState('');
  const [statusConfirm, setStatusConfirm] = useState<UserRow | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/users', { cache: 'no-store' });
      const json = await res.json();
      if (res.status === 401) {
        router.replace('/login?next=/users');
        return;
      }
      if (!res.ok || !json.ok) {
        setError(json.error || 'Gagal memuat daftar user.');
        setRows([]);
        return;
      }
      setRows(Array.isArray(json.rows) ? json.rows : []);
    } catch {
      setError('Tidak dapat terhubung ke server.');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => { void load(); }, [load]);

  const counts = useMemo(() => {
    const total = rows.length;
    const aktif = rows.filter((r) => r.aktif).length;
    const epic = rows.filter((r) => String(r.warehouseScope).toUpperCase() === 'EPIC').length;
    const gea = rows.filter((r) => String(r.warehouseScope).toUpperCase() === 'GEA').length;
    return { total, aktif, epic, gea };
  }, [rows]);

  // logout handled by AppNav

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, namaLengkap, password, role, warehouseScope, aktif: true }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || 'Gagal membuat user.');
        return;
      }
      setNotice(`User "${username.trim().toLowerCase()}" berhasil dibuat.`);
      setUsername(''); setNamaLengkap(''); setPassword(''); setRole('STAFF'); setWarehouseScope('ALL');
      await load();
    } catch {
      setError('Tidak dapat terhubung ke server.');
    } finally {
      setBusy(false);
    }
  }

  function startEdit(row: UserRow) {
    setEditingId(row.id);
    setEditNama(row.namaLengkap);
    setEditRole((ROLE_OPTIONS.includes(row.role as any) ? row.role : 'STAFF') as any);
    setEditScope((['ALL', 'EPIC', 'GEA'].includes(row.warehouseScope) ? row.warehouseScope : 'ALL') as any);
    setEditPassword('');
    setError(null); setNotice(null);
  }

  function cancelEdit() {
    setEditingId(null);
    setEditPassword('');
  }

  async function saveEdit(row: UserRow) {
    setBusy(true); setError(null); setNotice(null);
    try {
      const payload: any = { id: row.id, namaLengkap: editNama, role: editRole, warehouseScope: editScope };
      if (editPassword.trim()) payload.password = editPassword;
      const res = await fetch('/api/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || 'Gagal memperbarui user.');
        return;
      }
      setNotice(`User "${row.username}" berhasil diperbarui.`);
      setEditingId(null);
      setEditPassword('');
      await load();
    } catch {
      setError('Tidak dapat terhubung ke server.');
    } finally {
      setBusy(false);
    }
  }

  function requestToggleActive(row: UserRow) {
    setError(null);
    setNotice(null);
    setStatusConfirm(row);
  }

  async function confirmToggleActive() {
    if (!statusConfirm) return;
    const row = statusConfirm;
    const next = !row.aktif;
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await fetch('/api/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id, aktif: next }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || 'Gagal mengubah status user.');
        return;
      }
      setNotice(`Akun "${row.username}" berhasil ${next ? 'diaktifkan' : 'dinonaktifkan'}.`);
      setStatusConfirm(null);
      await load();
    } catch {
      setError('Tidak dapat terhubung ke server.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { setPage(1); }, [rows.length]);
  const pagedRows = paginate(rows, page, 10);

  return (
    <AppShell
      user={user}
      activeModule="users"
      pageTitle="Manajemen Pengguna"
      pageSubtitle="Kelola akun, role, dan akses gudang (khusus SPV/SUPERVISOR/HOD)."
    >

      {error && <div style={{ marginTop: 12 }}><ToastBanner tone="error" message={error} onClose={() => setError(null)} /></div>}
      {notice && <div style={{ marginTop: 12 }}><ToastBanner tone="success" message={notice} onClose={() => setNotice(null)} /></div>}

      <section style={kpiGrid}>
        <KpiCard label="Total Akun" value={counts.total} color="var(--text-main)" />
        <KpiCard label="Akun Aktif" value={counts.aktif} color="var(--success)" />
        <KpiCard label="Scope EPIC" value={counts.epic} color={EPIC} />
        <KpiCard label="Scope GEA" value={counts.gea} color={GEA} />
      </section>

      <section style={{ ...panel, marginTop: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <h2 style={{ ...sectionTitle, margin: 0 }}>Tambah User Baru</h2>
          <button type="button" style={ghostBtn} onClick={() => setImportOpen(true)} disabled={busy}>Import User</button>
        </div>
        <form onSubmit={handleCreate} style={formGrid}>
          <Field label="Username">
            <input style={input} value={username} onChange={(e) => setUsername(e.target.value)} placeholder="contoh: staff.epic" required />
          </Field>
          <Field label="Nama Lengkap">
            <input style={input} value={namaLengkap} onChange={(e) => setNamaLengkap(e.target.value)} placeholder="Nama lengkap" required />
          </Field>
          <Field label="Password">
            <input style={input} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Min. 6 karakter" required />
          </Field>
          <Field label="Role">
            <select style={input} value={role} onChange={(e) => setRole(e.target.value as any)}>
              {ROLE_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>
          <Field label="Akses Gudang">
            <select style={input} value={warehouseScope} onChange={(e) => setWarehouseScope(e.target.value as any)}>
              {SCOPE_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </Field>
          <div style={{ alignSelf: 'end' }}>
            <button type="submit" style={primaryBtn} disabled={busy}>{busy ? 'Menyimpan...' : 'Buat User'}</button>
          </div>
        </form>
        <p style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--text-subtle)' }}>Username akan disimpan huruf kecil (tanpa spasi). Password di-hash (bcrypt).</p>
      </section>

      <ImportModal
        open={importOpen}
        title="Import User"
        description="Email dipetakan ke username (bagian sebelum @). Password awal di-hash bcrypt."
        templateName="template_import_user"
        templateHeaders={['email', 'nama', 'role', 'warehouse_scope', 'password_awal']}
        templateRows={[['staff.epic@contoh.com', 'Staff EPIC', 'STAFF', 'EPIC', 'rahasia123']]}
        onClose={() => setImportOpen(false)}
        onImport={async (rows) => {
          const res = await fetch('/api/users/import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rows }),
          });
          const json = await res.json().catch(() => null);
          if (!res.ok || !json?.ok) throw new Error(json?.error || `Gagal import user (${res.status}).`);
          const s = json.summary ?? {};
          setNotice(`Import user: ${s.success || 0} berhasil, ${s.failed || 0} gagal.`);
          await load();
          return {
            success: Number(s.success) || 0,
            failed: Number(s.failed) || 0,
            errors: Array.isArray(json.errors) ? json.errors.map((e: any) => `Baris ${e.row} (${e.email || '-'}): ${e.error}`) : [],
          };
        }}
      />

      <section style={{ ...panel, marginTop: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <div>
            <h2 style={{ ...sectionTitle, margin: 0 }}>Daftar User</h2>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-subtle)' }}>{loading ? 'Memuat...' : `${rows.length} akun`}</p>
          </div>
          <button onClick={() => void load()} style={ghostBtn} disabled={loading}>Refresh</button>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={table}>
            <thead>
              <tr>
                <th style={th}>Username</th>
                <th style={th}>Nama Lengkap</th>
                <th style={th}>Role</th>
                <th style={th}>Scope</th>
                <th style={th}>Status</th>
                <th style={th}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td style={td} colSpan={6}><span style={{ color: 'var(--text-subtle)' }}>{loading ? 'Memuat data...' : 'Belum ada user.'}</span></td></tr>
              ) : pagedRows.map((row) => {
                const isEditing = editingId === row.id;
                const isSelf = row.id === user.id;
                return (
                  <tr key={row.id}>
                    <td style={td}>
                      <span style={mono}>{row.username}</span>
                      {isSelf && <span style={{ marginLeft: 8, fontSize: 11, color: 'var(--text-subtle)' }}>(Anda)</span>}
                    </td>
                    <td style={td}>
                      {isEditing ? <input style={{ ...input, minWidth: 180 }} value={editNama} onChange={(e) => setEditNama(e.target.value)} /> : row.namaLengkap}
                    </td>
                    <td style={td}>
                      {isEditing ? (
                        <select style={input} value={editRole} onChange={(e) => setEditRole(e.target.value as any)}>
                          {ROLE_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                      ) : <RoleBadge role={row.role} />}
                    </td>
                    <td style={td}>
                      {isEditing ? (
                        <select style={input} value={editScope} onChange={(e) => setEditScope(e.target.value as any)}>
                          {SCOPE_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                        </select>
                      ) : <ScopeBadge scope={row.warehouseScope} />}
                    </td>
                    <td style={td}><StatusBadge aktif={row.aktif} /></td>
                    <td style={td}>
                      {isEditing ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 220 }}>
                          <input style={input} type="password" value={editPassword} onChange={(e) => setEditPassword(e.target.value)} placeholder="Password baru (opsional)" />
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button style={smallPrimary} onClick={() => void saveEdit(row)} disabled={busy}>Simpan</button>
                            <button style={smallBtn} onClick={cancelEdit} disabled={busy}>Batal</button>
                          </div>
                          <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>Kosongkan password jika tidak ingin reset.</span>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button style={smallBtn} onClick={() => startEdit(row)} disabled={busy}>Ubah / Reset</button>
                          <button style={row.aktif ? smallDanger : smallBtn} onClick={() => requestToggleActive(row)} disabled={busy || (isSelf && row.aktif)}>
                            {row.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <TablePagination total={rows.length} page={page} pageSize={10} onPageChange={setPage} />
      </section>

      <DialogModal
        open={!!statusConfirm}
        title={statusConfirm?.aktif ? 'Nonaktifkan User' : 'Aktifkan User'}
        description={statusConfirm ? `Yakin ingin ${statusConfirm.aktif ? 'menonaktifkan' : 'mengaktifkan'} akun "${statusConfirm.username}"?` : undefined}
        confirmLabel={statusConfirm?.aktif ? 'Ya, Nonaktifkan' : 'Ya, Aktifkan'}
        cancelLabel="Batal"
        danger={!!statusConfirm?.aktif}
        busy={busy}
        onClose={() => { if (!busy) setStatusConfirm(null); }}
        onConfirm={() => void confirmToggleActive()}
      />
    </AppShell>
  );
}

function KpiCard({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div style={panel}>
      <div style={{ fontSize: 12, color: 'var(--text-subtle)', fontWeight: 600 }}>{label}</div>
      <div style={{ marginTop: 6, fontSize: 28, fontWeight: 800, color }}>{value}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label style={labelStyle}><span>{label}</span>{children}</label>;
}

function RoleBadge({ role }: { role: string }) {
  const r = String(role || '').toUpperCase();
  const isMgr = ['SPV', 'SUPERVISOR', 'HOD'].includes(r);
  return <span style={{ ...pillBase, background: isMgr ? '#eff6ff' : 'var(--surface-muted)', color: isMgr ? '#1d4ed8' : 'var(--text-muted)', border: `1px solid ${isMgr ? '#bfdbfe' : 'var(--border-subtle)'}` }}>{r || '-'}</span>;
}

function ScopeBadge({ scope }: { scope: string }) {
  const s = String(scope || 'ALL').toUpperCase();
  const map: Record<string, { color: string; bg: string; border: string; label: string }> = {
    EPIC: { color: EPIC, bg: 'var(--surface)7ed', border: 'var(--brand-border)', label: 'CV. EPIC' },
    GEA: { color: GEA, bg: '#eff6ff', border: '#bfdbfe', label: 'PT. GEA' },
    ALL: { color: 'var(--text-muted)', bg: 'var(--surface-muted)', border: 'var(--border-strong)', label: 'ALL' },
  };
  const c = map[s] || map.ALL;
  return <span style={{ ...pillBase, color: c.color, background: c.bg, border: `1px solid ${c.border}` }}>{c.label}</span>;
}

function StatusBadge({ aktif }: { aktif: boolean }) {
  return <span style={{ ...pillBase, color: aktif ? 'var(--success)' : 'var(--danger)', background: aktif ? '#ecfdf5' : '#fef2f2', border: `1px solid ${aktif ? '#a7f3d0' : '#fecaca'}` }}>{aktif ? 'AKTIF' : 'NONAKTIF'}</span>;
}

const pageStyle: React.CSSProperties = { maxWidth: 1280, margin: '0 auto', padding: '20px 16px 40px', fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif' };
const headerStyle: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start', padding: '18px 20px', background: 'var(--surface)', border: '1px solid var(--border-subtle)', borderRadius: 14 };
const eyebrow: React.CSSProperties = { margin: 0, fontSize: 12, fontWeight: 700, color: 'var(--text-subtle)', letterSpacing: 0.4 };
const title: React.CSSProperties = { margin: '4px 0 6px', fontSize: 28, lineHeight: 1.2, color: 'var(--text-main)' };
const sub: React.CSSProperties = { margin: 0, fontSize: 13, color: 'var(--text-subtle)' };
const userBadge: React.CSSProperties = { fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 };
const navStyle: React.CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 };
const navLink: React.CSSProperties = { display: 'inline-block', padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text-muted)', textDecoration: 'none', fontSize: 13, fontWeight: 600 };
const navLinkActive: React.CSSProperties = { ...navLink, border: '1px solid var(--text-main)', color: 'var(--text-main)', background: 'var(--surface-muted)' };
const kpiGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, marginTop: 16 };
const panel: React.CSSProperties = { background: 'var(--surface)', border: '1px solid rgba(226,232,240,0.75)', borderRadius: 16, padding: 18, boxShadow: '0 2px 8px rgba(15,23,42,0.04)' };
const sectionTitle: React.CSSProperties = { margin: '0 0 10px', fontSize: 16, color: 'var(--text-main)' };
const formGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 };
const labelStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 };
const input: React.CSSProperties = { padding: '10px 10px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--surface)', fontSize: 13, color: 'var(--text-main)', minWidth: 0 };
const primaryBtn: React.CSSProperties = { padding: '10px 14px', borderRadius: 8, border: '1px solid var(--text-main)', background: 'var(--text-main)', color: 'var(--surface)', fontSize: 13, fontWeight: 700, cursor: 'pointer' };
const ghostBtn: React.CSSProperties = { padding: '9px 14px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text-muted)', fontSize: 13, fontWeight: 600, cursor: 'pointer' };
const smallBtn: React.CSSProperties = { padding: '6px 10px', borderRadius: 7, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text-muted)', fontSize: 12, fontWeight: 600, cursor: 'pointer' };
const smallPrimary: React.CSSProperties = { ...smallBtn, border: '1px solid var(--text-main)', background: 'var(--text-main)', color: 'var(--surface)' };
const smallDanger: React.CSSProperties = { ...smallBtn, border: '1px solid #fecaca', color: 'var(--danger)', background: 'var(--surface)5f5' };
const table: React.CSSProperties = { width: '100%', borderCollapse: 'separate', borderSpacing: '0 6px', fontSize: 13 };
const th: React.CSSProperties = { textAlign: 'left', padding: '8px 14px', borderBottom: 'none', color: 'var(--text-subtle)', fontWeight: 700, whiteSpace: 'nowrap', fontSize: 11, letterSpacing: '0.05em', textTransform: 'uppercase' };
const td: React.CSSProperties = { padding: '14px 14px', borderBottom: 'none', background: 'var(--surface)', color: 'var(--text-muted)', verticalAlign: 'middle', boxShadow: '0 1px 3px rgba(15,23,42,0.03)' };
const mono: React.CSSProperties = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12 };
const pillBase: React.CSSProperties = { display: 'inline-block', padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' };
const errorBox: React.CSSProperties = { marginTop: 12, padding: '10px 12px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: 'var(--danger)', fontSize: 13 };
const noticeBox: React.CSSProperties = { marginTop: 12, padding: '10px 12px', borderRadius: 8, background: '#ecfdf5', border: '1px solid #a7f3d0', color: 'var(--success)', fontSize: 13 };
