'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import DialogModal from '@/components/ui/DialogModal';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import type { WarehouseEntity, WorkspaceUser } from './types';
import { Field, StatusPill, buttonGhost, buttonPrimary, formGrid, inputStyle, panel, smallBtn, tableStyle, td, th, todayWitaIso } from './shared';

type FatAccount = { id: number; code: string; name: string; category: string; parentCode: string | null; normalBalance: string; isActive: boolean };
type FatJournalLine = { id: number; accountId: number; debit: number; credit: number; memo: string | null };
type FatJournal = { id: number; journalNo: string; date: string; period: string; description: string | null; sourceType: string | null; sourceId: string | null; status: string; createdBy: string | null; lines: FatJournalLine[]; totalDebit: number; totalCredit: number };
type LedgerRow = { lineId: number; journalId: number; date: string; journalNo: string; description: string | null; memo: string | null; debit: number; credit: number; saldo: number };
type TrialRow = { accountId: number; code: string; name: string; normalBalance: string; debit: number; credit: number; saldo: number };
type LedgerData = { filters: { month: string; from: string; to: string; accountId: number | null }; account: { id: number; code: string; name: string; normalBalance: string } | null; openingBalance: number; rows: LedgerRow[]; trialBalance: TrialRow[]; totals: { debit: number; credit: number; saldo: number } };
type AccountModalState = { id?: number; code: string; name: string; category: string; parentCode: string; normalBalance: string; isActive: boolean };
type JournalLineDraft = { key: string; accountId: string; debit: string; credit: string; memo: string };

const FAT_SUBMENU: Array<{ key: 'accounts' | 'journals' | 'ledger'; label: string }> = [
  { key: 'accounts', label: 'Daftar Akun (CoA)' },
  { key: 'journals', label: 'Jurnal Umum' },
  { key: 'ledger', label: 'Buku Besar & Neraca Saldo' },
];
const CATEGORIES = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'COGS', 'EXPENSE'];
const NORMAL_BALANCES = ['DEBIT', 'CREDIT'];

function makeKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
function emptyJournalLine(): JournalLineDraft {
  return { key: makeKey(), accountId: '', debit: '', credit: '', memo: '' };
}
function fmtNum(n: number) {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 });
}
function fmtRupiah(n: number) {
  if (!Number.isFinite(n)) return 'Rp 0';
  return `Rp ${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
}
function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}
function thisMonthIso() {
  return todayWitaIso().slice(0, 7);
}

export default function FatTab({
  entity, color, busy, postJson, pushToast, user,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  postJson: (url: string, method: string, body: any) => Promise<any>;
  pushToast: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  user: WorkspaceUser;
}) {
  const apiBase = `/api/warehouse/${entity.toLowerCase()}/fat`;
  const [sub, setSub] = useState<'accounts' | 'journals' | 'ledger'>('accounts');

  const [accounts, setAccounts] = useState<FatAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [accountQ, setAccountQ] = useState('');
  const [accountModal, setAccountModal] = useState<AccountModalState | null>(null);
  const [accountSaving, setAccountSaving] = useState(false);

  const [journals, setJournals] = useState<FatJournal[]>([]);
  const [journalsLoading, setJournalsLoading] = useState(false);
  const [journalModalOpen, setJournalModalOpen] = useState(false);
  const [journalHeader, setJournalHeader] = useState({ date: todayWitaIso(), description: '', sourceType: '', sourceId: '' });
  const [journalLines, setJournalLines] = useState<JournalLineDraft[]>([emptyJournalLine(), emptyJournalLine()]);
  const [journalSaving, setJournalSaving] = useState(false);
  const [journalAction, setJournalAction] = useState<{ row: FatJournal; action: 'POST' | 'VOID' } | null>(null);
  const [journalActionBusy, setJournalActionBusy] = useState(false);

  const [ledgerAccountId, setLedgerAccountId] = useState('');
  const [ledgerMonth, setLedgerMonth] = useState(thisMonthIso());
  const [ledgerFrom, setLedgerFrom] = useState('');
  const [ledgerTo, setLedgerTo] = useState('');
  const [ledger, setLedger] = useState<LedgerData | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const loadAccounts = useCallback(async () => {
    setAccountsLoading(true);
    try {
      const res = await fetch(`${apiBase}/accounts`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || `Gagal memuat akun (${res.status}).`);
      setAccounts(json.rows ?? []);
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Gagal memuat akun.');
    } finally {
      setAccountsLoading(false);
    }
  }, [apiBase, pushToast]);

  const loadJournals = useCallback(async () => {
    setJournalsLoading(true);
    try {
      const res = await fetch(`${apiBase}/journals`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || `Gagal memuat jurnal (${res.status}).`);
      setJournals(json.rows ?? []);
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Gagal memuat jurnal.');
    } finally {
      setJournalsLoading(false);
    }
  }, [apiBase, pushToast]);

  useEffect(() => { void loadAccounts(); }, [loadAccounts]);
  useEffect(() => { void loadJournals(); }, [loadJournals]);

  const accountOptions = useMemo<SearchableOption[]>(
    () => accounts.filter((a) => a.isActive).map((a) => ({ value: String(a.id), label: `${a.code} — ${a.name}`, subLabel: `${a.category} · ${a.normalBalance}`, keywords: `${a.code} ${a.name} ${a.category}` })),
    [accounts]
  );
  const filteredAccounts = useMemo(() => {
    const q = accountQ.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter((a) => `${a.code} ${a.name} ${a.category}`.toLowerCase().includes(q));
  }, [accounts, accountQ]);

  const journalTotals = useMemo(() => {
    const debit = journalLines.reduce((acc, l) => acc + Math.max(0, toNum(l.debit)), 0);
    const credit = journalLines.reduce((acc, l) => acc + Math.max(0, toNum(l.credit)), 0);
    const balanced = Math.abs(debit - credit) < 0.005 && debit > 0;
    return { debit, credit, balanced };
  }, [journalLines]);

  function openCreateAccount() {
    setAccountModal({ code: '', name: '', category: 'ASSET', parentCode: '', normalBalance: 'DEBIT', isActive: true });
  }
  function openEditAccount(a: FatAccount) {
    setAccountModal({ id: a.id, code: a.code, name: a.name, category: a.category, parentCode: a.parentCode || '', normalBalance: a.normalBalance, isActive: a.isActive });
  }
  async function saveAccount() {
    if (!accountModal || accountSaving) return;
    if (!accountModal.code.trim() || !accountModal.name.trim()) { pushToast('error', 'Kode dan nama akun wajib diisi.'); return; }
    setAccountSaving(true);
    try {
      const isEdit = accountModal.id !== undefined;
      await postJson(`${apiBase}/accounts`, isEdit ? 'PATCH' : 'POST', {
        ...(isEdit ? { id: accountModal.id } : {}),
        code: accountModal.code.trim(),
        name: accountModal.name.trim(),
        category: accountModal.category,
        parentCode: accountModal.parentCode.trim() || undefined,
        normalBalance: accountModal.normalBalance,
        isActive: accountModal.isActive,
      });
      pushToast('success', isEdit ? 'Akun diperbarui.' : 'Akun baru ditambahkan.');
      setAccountModal(null);
      await loadAccounts();
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Gagal menyimpan akun.');
    } finally {
      setAccountSaving(false);
    }
  }
  async function toggleAccountActive(a: FatAccount) {
    try {
      await postJson(`${apiBase}/accounts`, 'PATCH', { id: a.id, isActive: !a.isActive });
      pushToast('success', `Akun ${a.code} ${a.isActive ? 'dinonaktifkan' : 'diaktifkan'}.`);
      await loadAccounts();
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Gagal mengubah status akun.');
    }
  }

  function openCreateJournal() {
    setJournalHeader({ date: todayWitaIso(), description: '', sourceType: '', sourceId: '' });
    setJournalLines([emptyJournalLine(), emptyJournalLine()]);
    setJournalModalOpen(true);
  }
  function setLine(key: string, patch: Partial<JournalLineDraft>) {
    setJournalLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }
  async function saveJournal() {
    if (journalSaving) return;
    if (!journalTotals.balanced) { pushToast('error', 'Total debit dan kredit harus sama dan lebih dari 0.'); return; }
    for (let i = 0; i < journalLines.length; i++) {
      if (!journalLines[i].accountId) { pushToast('error', `Baris #${i + 1}: pilih akun.`); return; }
    }
    setJournalSaving(true);
    try {
      await postJson(`${apiBase}/journals`, 'POST', {
        date: journalHeader.date,
        description: journalHeader.description.trim() || undefined,
        sourceType: journalHeader.sourceType.trim() || undefined,
        sourceId: journalHeader.sourceId.trim() || undefined,
        lines: journalLines.map((l) => ({
          accountId: Number(l.accountId),
          debit: l.debit === '' ? 0 : Number(l.debit),
          credit: l.credit === '' ? 0 : Number(l.credit),
          memo: l.memo.trim() || undefined,
        })),
      });
      pushToast('success', 'Jurnal berhasil dibuat (DRAFT).');
      setJournalModalOpen(false);
      await loadJournals();
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Gagal menyimpan jurnal.');
    } finally {
      setJournalSaving(false);
    }
  }
  async function submitJournalAction() {
    if (!journalAction) return;
    setJournalActionBusy(true);
    try {
      await postJson(`${apiBase}/journals/${journalAction.row.id}`, 'PATCH', { action: journalAction.action });
      pushToast('success', journalAction.action === 'POST' ? 'Jurnal diposting.' : 'Jurnal di-VOID.');
      setJournalAction(null);
      await loadJournals();
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Gagal memproses jurnal.');
    } finally {
      setJournalActionBusy(false);
    }
  }

  async function loadLedger() {
    setLedgerLoading(true);
    try {
      const qs = new URLSearchParams({ month: ledgerMonth });
      if (ledgerFrom) qs.set('from', ledgerFrom);
      if (ledgerTo) qs.set('to', ledgerTo);
      if (ledgerAccountId) qs.set('accountId', ledgerAccountId);
      const res = await fetch(`${apiBase}/ledger?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || `Gagal memuat buku besar (${res.status}).`);
      setLedger(json as LedgerData);
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Gagal memuat buku besar.');
      setLedger(null);
    } finally {
      setLedgerLoading(false);
    }
  }

  return (
    <section style={{ marginTop: 14 }}>
      <div style={panel}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800, color: '#0f172a' }}>FAT / Akuntansi</div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>Finance, Accounting &amp; Tax · {entity === 'EPIC' ? 'CV. EPIC' : 'PT. GEA'} · {user.namaLengkap}</div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {FAT_SUBMENU.map((m) => {
              const active = sub === m.key;
              return (
                <button key={m.key} type="button" onClick={() => setSub(m.key)} style={{ padding: '7px 11px', borderRadius: 999, border: `1px solid ${active ? color : '#D7DFE8'}`, background: active ? '#fff7ed' : '#fff', color: active ? color : '#475569', fontSize: 12, fontWeight: 700, cursor: 'pointer', minHeight: 34 }}>
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {sub === 'accounts' && (
        <div style={{ ...panel, marginTop: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 10 }}>
            <label style={{ ...filterLabel, flex: 1, minWidth: 220, maxWidth: 360 }}>
              Pencarian akun
              <input style={inputStyle} value={accountQ} onChange={(e) => setAccountQ(e.target.value)} placeholder="Cari kode / nama / kategori..." />
            </label>
            <button type="button" style={buttonPrimary(color)} onClick={openCreateAccount}>+ Tambah Akun</button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={tableStyle}>
              <thead><tr><th style={th}>Kode</th><th style={th}>Nama Akun</th><th style={th}>Kategori</th><th style={th}>Saldo Normal</th><th style={th}>Parent</th><th style={th}>Status</th><th style={th}>Aksi</th></tr></thead>
              <tbody>
                {accountsLoading ? <tr><td style={td} colSpan={7}>Memuat akun...</td></tr> : filteredAccounts.length === 0 ? <tr><td style={td} colSpan={7}>Tidak ada akun.</td></tr> : filteredAccounts.map((a) => (
                  <tr key={a.id}>
                    <td style={{ ...td, fontWeight: 700 }}>{a.code}</td>
                    <td style={td}>{a.name}</td>
                    <td style={td}>{a.category}</td>
                    <td style={td}>{a.normalBalance}</td>
                    <td style={td}>{a.parentCode || '-'}</td>
                    <td style={td}><StatusPill status={a.isActive ? 'AKTIF' : 'NONAKTIF'} /></td>
                    <td style={td}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button type="button" style={smallBtn(color)} onClick={() => openEditAccount(a)} disabled={busy}>Edit</button>
                        <button type="button" style={{ ...smallBtn(a.isActive ? '#B91C1C' : '#047857'), color: a.isActive ? '#B91C1C' : '#047857' }} onClick={() => void toggleAccountActive(a)} disabled={busy}>{a.isActive ? 'Nonaktifkan' : 'Aktifkan'}</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {sub === 'journals' && (
        <div style={{ ...panel, marginTop: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: '#0f172a' }}>Jurnal Umum</div>
            <button type="button" style={buttonPrimary(color)} onClick={openCreateJournal}>+ Buat Jurnal</button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={tableStyle}>
              <thead><tr><th style={th}>No Jurnal</th><th style={th}>Tanggal</th><th style={th}>Deskripsi</th><th style={th}>Status</th><th style={{ ...th, textAlign: 'right' }}>Debit</th><th style={{ ...th, textAlign: 'right' }}>Kredit</th><th style={th}>Aksi</th></tr></thead>
              <tbody>
                {journalsLoading ? <tr><td style={td} colSpan={7}>Memuat jurnal...</td></tr> : journals.length === 0 ? <tr><td style={td} colSpan={7}>Belum ada jurnal.</td></tr> : journals.map((j) => (
                  <tr key={j.id}>
                    <td style={{ ...td, fontWeight: 700 }}>{j.journalNo}</td>
                    <td style={td}>{j.date}</td>
                    <td style={{ ...td, whiteSpace: 'normal' }}>{j.description || '-'}</td>
                    <td style={td}><StatusPill status={j.status} /></td>
                    <td style={numTd}>{fmtRupiah(j.totalDebit)}</td>
                    <td style={numTd}>{fmtRupiah(j.totalCredit)}</td>
                    <td style={td}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {j.status === 'DRAFT' && <button type="button" style={smallBtn('#047857')} onClick={() => setJournalAction({ row: j, action: 'POST' })} disabled={busy}>Posting</button>}
                        {j.status !== 'VOID' && <button type="button" style={{ ...smallBtn('#B91C1C'), color: '#B91C1C' }} onClick={() => setJournalAction({ row: j, action: 'VOID' })} disabled={busy}>Void</button>}
                        {j.status === 'VOID' && <span style={{ color: '#94a3b8', fontSize: 12 }}>-</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {sub === 'ledger' && (
        <div style={{ ...panel, marginTop: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
            <label style={{ ...filterLabel, flex: 1, minWidth: 240 }}>
              Akun
              <SearchableSelect value={ledgerAccountId} onChange={setLedgerAccountId} options={accountOptions} placeholder="Cari kode / nama akun..." allowManual={false} emptyText="Akun tidak ditemukan" />
            </label>
            <label style={filterLabel}>Bulan<input style={{ ...inputStyle, width: 145 }} type="month" value={ledgerMonth} onChange={(e) => setLedgerMonth(e.target.value)} /></label>
            <label style={filterLabel}>Dari<input style={{ ...inputStyle, width: 140 }} type="date" value={ledgerFrom} onChange={(e) => setLedgerFrom(e.target.value)} /></label>
            <label style={filterLabel}>Sampai<input style={{ ...inputStyle, width: 140 }} type="date" value={ledgerTo} onChange={(e) => setLedgerTo(e.target.value)} /></label>
            <button type="button" style={buttonPrimary(color)} onClick={() => void loadLedger()} disabled={ledgerLoading}>{ledgerLoading ? 'Memuat...' : 'Tampilkan'}</button>
          </div>

          {ledger && (
            <div style={{ display: 'grid', gap: 12 }}>
              {ledger.account && (
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 12, color: '#475569' }}>
                  <span>Akun: <b style={{ color: '#0f172a' }}>{ledger.account.code} — {ledger.account.name}</b></span>
                  <span>Saldo Awal: <b style={{ color: '#0f172a' }}>{fmtNum(ledger.openingBalance)}</b></span>
                  <span>Total Debit: <b style={{ color: '#047857' }}>{fmtRupiah(ledger.totals.debit)}</b></span>
                  <span>Total Kredit: <b style={{ color: '#b45309' }}>{fmtRupiah(ledger.totals.credit)}</b></span>
                </div>
              )}
              <div style={{ overflowX: 'auto', border: '1px solid #e5e7eb', borderRadius: 10 }}>
                <table style={tableStyle}>
                  <thead><tr><th style={th}>Tanggal</th><th style={th}>No Jurnal</th><th style={th}>Keterangan</th><th style={th}>Memo</th><th style={{ ...th, textAlign: 'right' }}>Debit</th><th style={{ ...th, textAlign: 'right' }}>Kredit</th><th style={{ ...th, textAlign: 'right' }}>Saldo</th></tr></thead>
                  <tbody>
                    {ledger.rows.length === 0 ? <tr><td style={td} colSpan={7}>Tidak ada mutasi pada periode ini.</td></tr> : ledger.rows.map((r) => (
                      <tr key={r.lineId}>
                        <td style={td}>{r.date}</td>
                        <td style={{ ...td, fontWeight: 600 }}>{r.journalNo}</td>
                        <td style={{ ...td, whiteSpace: 'normal' }}>{r.description || '-'}</td>
                        <td style={{ ...td, whiteSpace: 'normal' }}>{r.memo || '-'}</td>
                        <td style={numTd}>{r.debit ? fmtRupiah(r.debit) : '-'}</td>
                        <td style={numTd}>{r.credit ? fmtRupiah(r.credit) : '-'}</td>
                        <td style={{ ...numTd, fontWeight: 700 }}>{fmtNum(r.saldo)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div>
                <div style={{ fontSize: 13, fontWeight: 800, color: '#0f172a', marginBottom: 8 }}>Neraca Saldo (s.d. akhir periode)</div>
                <div style={{ overflowX: 'auto', border: '1px solid #e5e7eb', borderRadius: 10 }}>
                  <table style={tableStyle}>
                    <thead><tr><th style={th}>Kode</th><th style={th}>Akun</th><th style={th}>Normal</th><th style={{ ...th, textAlign: 'right' }}>Debit</th><th style={{ ...th, textAlign: 'right' }}>Kredit</th><th style={{ ...th, textAlign: 'right' }}>Saldo</th></tr></thead>
                    <tbody>
                      {ledger.trialBalance.length === 0 ? <tr><td style={td} colSpan={6}>Belum ada jurnal POSTED.</td></tr> : ledger.trialBalance.map((r) => (
                        <tr key={r.accountId}>
                          <td style={{ ...td, fontWeight: 700 }}>{r.code}</td>
                          <td style={td}>{r.name}</td>
                          <td style={td}>{r.normalBalance}</td>
                          <td style={numTd}>{fmtRupiah(r.debit)}</td>
                          <td style={numTd}>{fmtRupiah(r.credit)}</td>
                          <td style={{ ...numTd, fontWeight: 700 }}>{fmtNum(r.saldo)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <DialogModal
        open={!!accountModal}
        title={accountModal?.id !== undefined ? 'Edit Akun CoA' : 'Tambah Akun CoA'}
        onClose={() => !accountSaving && setAccountModal(null)}
        onConfirm={() => void saveAccount()}
        confirmLabel={accountSaving ? 'Menyimpan...' : 'Simpan Akun'}
        cancelLabel="Batal"
        busy={accountSaving}
        maxWidth={720}
      >
        {accountModal && (
          <div style={formGrid}>
            <Field label="Kode Akun"><input style={inputStyle} value={accountModal.code} onChange={(e) => setAccountModal({ ...accountModal, code: e.target.value })} placeholder="Contoh: 1-1300" /></Field>
            <Field label="Nama Akun"><input style={inputStyle} value={accountModal.name} onChange={(e) => setAccountModal({ ...accountModal, name: e.target.value })} /></Field>
            <Field label="Kategori">
              <select style={inputStyle} value={accountModal.category} onChange={(e) => setAccountModal({ ...accountModal, category: e.target.value })}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Saldo Normal">
              <select style={inputStyle} value={accountModal.normalBalance} onChange={(e) => setAccountModal({ ...accountModal, normalBalance: e.target.value })}>
                {NORMAL_BALANCES.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </Field>
            <Field label="Parent Code (opsional)"><input style={inputStyle} value={accountModal.parentCode} onChange={(e) => setAccountModal({ ...accountModal, parentCode: e.target.value })} placeholder="Contoh: 1-1000" /></Field>
            <label style={{ ...filterLabel, flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 18 }}>
              <input type="checkbox" checked={accountModal.isActive} onChange={(e) => setAccountModal({ ...accountModal, isActive: e.target.checked })} />
              Akun aktif
            </label>
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={journalModalOpen}
        title="Buat Jurnal Umum"
        description="Double-entry: total debit harus sama dengan total kredit."
        onClose={() => !journalSaving && setJournalModalOpen(false)}
        onConfirm={() => void saveJournal()}
        confirmLabel={journalSaving ? 'Menyimpan...' : 'Simpan Jurnal'}
        cancelLabel="Batal"
        busy={journalSaving}
        confirmDisabled={!journalTotals.balanced}
        maxWidth={980}
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={formGrid}>
            <Field label="Tanggal"><input style={inputStyle} type="date" value={journalHeader.date} onChange={(e) => setJournalHeader({ ...journalHeader, date: e.target.value })} /></Field>
            <Field label="Deskripsi"><input style={inputStyle} value={journalHeader.description} onChange={(e) => setJournalHeader({ ...journalHeader, description: e.target.value })} /></Field>
            <Field label="Source Type (opsional)"><input style={inputStyle} value={journalHeader.sourceType} onChange={(e) => setJournalHeader({ ...journalHeader, sourceType: e.target.value })} placeholder="Contoh: MANUAL" /></Field>
            <Field label="Source ID (opsional)"><input style={inputStyle} value={journalHeader.sourceId} onChange={(e) => setJournalHeader({ ...journalHeader, sourceId: e.target.value })} /></Field>
          </div>

          <div style={{ overflowX: 'auto', border: '1px solid #e5e7eb', borderRadius: 10 }}>
            <table style={tableStyle}>
              <thead><tr><th style={th}>Akun</th><th style={th}>Memo</th><th style={{ ...th, textAlign: 'right' }}>Debit</th><th style={{ ...th, textAlign: 'right' }}>Kredit</th><th style={th}>Aksi</th></tr></thead>
              <tbody>
                {journalLines.map((l) => (
                  <tr key={l.key}>
                    <td style={{ ...td, minWidth: 230 }}>
                      <SearchableSelect value={l.accountId} onChange={(v) => setLine(l.key, { accountId: v })} options={accountOptions} placeholder="Pilih akun..." allowManual={false} emptyText="Akun tidak ditemukan" />
                    </td>
                    <td style={td}><input style={inputStyle} value={l.memo} onChange={(e) => setLine(l.key, { memo: e.target.value })} placeholder="Memo baris" /></td>
                    <td style={td}><input style={{ ...inputStyle, width: 130 }} type="number" min={0} step="any" value={l.debit} onChange={(e) => setLine(l.key, { debit: e.target.value, credit: '' })} /></td>
                    <td style={td}><input style={{ ...inputStyle, width: 130 }} type="number" min={0} step="any" value={l.credit} onChange={(e) => setLine(l.key, { credit: e.target.value, debit: '' })} /></td>
                    <td style={td}><button type="button" style={{ ...buttonGhost, minHeight: 32, padding: '4px 10px' }} onClick={() => setJournalLines((prev) => prev.length <= 2 ? prev : prev.filter((x) => x.key !== l.key))} disabled={journalLines.length <= 2}>×</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" style={buttonGhost} onClick={() => setJournalLines((prev) => [...prev, emptyJournalLine()])}>+ Tambah Baris</button>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12, fontWeight: 700 }}>
              <span style={{ color: '#047857' }}>Debit: {fmtRupiah(journalTotals.debit)}</span>
              <span style={{ color: '#b45309' }}>Kredit: {fmtRupiah(journalTotals.credit)}</span>
              <span style={{ color: journalTotals.balanced ? '#047857' : '#B91C1C' }}>{journalTotals.balanced ? 'Seimbang' : 'Belum seimbang'}</span>
            </div>
          </div>
        </div>
      </DialogModal>

      <DialogModal
        open={!!journalAction}
        title={journalAction?.action === 'POST' ? 'Posting Jurnal' : 'Void Jurnal'}
        description={journalAction ? `${journalAction.action === 'POST' ? 'Posting' : 'Void'} jurnal ${journalAction.row.journalNo}?` : undefined}
        onClose={() => !journalActionBusy && setJournalAction(null)}
        onConfirm={() => void submitJournalAction()}
        confirmLabel={journalActionBusy ? 'Memproses...' : journalAction?.action === 'POST' ? 'Posting' : 'Void'}
        cancelLabel="Batal"
        busy={journalActionBusy}
        danger={journalAction?.action === 'VOID'}
        maxWidth={520}
      >
        <div style={{ fontSize: 13, color: '#475569' }}>
          {journalAction?.action === 'POST' ? 'Jurnal akan diposting dan masuk ke Buku Besar / Neraca Saldo.' : 'Jurnal akan di-VOID dan tidak dihitung di Buku Besar.'}
        </div>
      </DialogModal>
    </section>
  );
}

const filterLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#4b5563', fontWeight: 600 };
const numTd: React.CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
