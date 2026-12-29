'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import DialogModal from '@/components/ui/DialogModal';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import { downloadCsv } from '@/lib/import-export';
import ExportGsheetButton from '@/components/ui/ExportGsheetButton';
import ImportModal from './ImportModal';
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
type FatInvoiceItem = { id?: number; kodeBarang: string | null; namaBarang: string | null; qty: number; unitPrice: number; subtotal: number };
type FatInvoice = { id: number; type: string; invoiceNo: string; date: string; dueDate: string | null; partnerName: string | null; refDoOrPo: string | null; subtotal: number; taxRate: number; taxAmount: number; totalAmount: number; paidAmount: number; status: string; notes: string | null; createdBy: string | null; journalNo?: string | null; items: FatInvoiceItem[] };
type FatTaxRecordView = { id: number; invoiceId: number; taxType: string; nsfp: string | null; taxDate: string | null; dppAmount: number; taxRate: number; taxAmount: number; status: string; notes: string | null; invoiceNo: string; invoiceType: string; partnerName: string | null; invoiceDate: string };
type InvoiceItemDraft = { key: string; kodeBarang: string; namaBarang: string; qty: string; unitPrice: string };
type SourceRow = { ref: string; partnerName: string; date: string; totalQty: number; skuCount?: number; totalNilai?: number };
type FatIconName = 'accounts' | 'journal' | 'ledger' | 'receivable' | 'payable' | 'tax';
type LedgerFilters = { accountId: string; month: string; from: string; to: string };
type FatView = 'menu' | 'accounts' | 'journals' | 'ledger' | 'ar' | 'ap' | 'tax';

const CATEGORIES = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'COGS', 'EXPENSE'];
const NORMAL_BALANCES = ['DEBIT', 'CREDIT'];

const FAT_MENU: Array<{ key: FatView; label: string; desc: string; icon: FatIconName }> = [
  { key: 'accounts', label: 'Daftar Akun (CoA)', desc: 'Kelola master akun 1-xxxx s.d. 6-xxxx.', icon: 'accounts' },
  { key: 'journals', label: 'Jurnal Umum', desc: 'Input jurnal double-entry, posting & void.', icon: 'journal' },
  { key: 'ledger', label: 'Buku Besar & Neraca Saldo', desc: 'Mutasi per akun & saldo kumulatif.', icon: 'ledger' },
  { key: 'ar', label: 'Faktur Penjualan (AR)', desc: 'Tarik dari No. DO Outbound, status bayar, cetak PDF, pelunasan.', icon: 'receivable' },
  { key: 'ap', label: 'Faktur Pembelian (AP)', desc: 'Tarik dari PO Procurement, status bayar, cetak PDF, pelunasan.', icon: 'payable' },
  { key: 'tax', label: 'Perpajakan (PPN & PPh)', desc: 'Rekap PPN masukan/keluaran, PPh, NSFP, dan export e-Faktur.', icon: 'tax' },
];

function FatIcon({ name, size = 20 }: { name: FatIconName; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (name) {
    case 'accounts':
      return <svg {...common}><path d="M9 4h6l1 2h2v14H6V6h2l1-2Z" /><path d="M9 12h6M9 16h6" /></svg>;
    case 'journal':
      return <svg {...common}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" /><path d="M14 3v5h5" /><path d="M9 13h6M9 17h6" /></svg>;
    case 'ledger':
      return <svg {...common}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" /><path d="M9 7h7M9 11h7" /></svg>;
    case 'receivable':
      return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v10" /><path d="m8 13 4 4 4-4" /></svg>;
    case 'payable':
      return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 17V7" /><path d="m8 11 4-4 4 4" /></svg>;
    case 'tax':
      return <svg {...common}><path d="M5 2h14v20l-3-2-3 2-3-2-3 2-2-1.5V2Z" /><path d="M9 7h6M9 11h6M9 15h3" /></svg>;
  }
}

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
  const entityLabel = entity === 'EPIC' ? 'CV EPIC' : 'PT GEA';
  const [view, setView] = useState<FatView>('menu');

  const [accounts, setAccounts] = useState<FatAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [accountQ, setAccountQ] = useState('');
  const [accountModal, setAccountModal] = useState<AccountModalState | null>(null);
  const [accountSaving, setAccountSaving] = useState(false);

  const [journals, setJournals] = useState<FatJournal[]>([]);
  const [journalsLoading, setJournalsLoading] = useState(false);
  const [journalModalOpen, setJournalModalOpen] = useState(false);
  const [journalImportOpen, setJournalImportOpen] = useState(false);
  const [coaImportOpen, setCoaImportOpen] = useState(false);
  const [invoiceImportOpen, setInvoiceImportOpen] = useState(false);
  const [paymentImportOpen, setPaymentImportOpen] = useState(false);
  const [taxImportOpen, setTaxImportOpen] = useState(false);
  const [journalHeader, setJournalHeader] = useState({ date: todayWitaIso(), description: '', sourceType: '', sourceId: '' });
  const [journalLines, setJournalLines] = useState<JournalLineDraft[]>([emptyJournalLine(), emptyJournalLine()]);
  const [journalSaving, setJournalSaving] = useState(false);
  const [journalAction, setJournalAction] = useState<{ row: FatJournal; action: 'POST' | 'VOID' } | null>(null);
  const [journalActionBusy, setJournalActionBusy] = useState(false);

  const [ledgerFilters, setLedgerFilters] = useState<LedgerFilters>({ accountId: '', month: thisMonthIso(), from: '', to: '' });
  const [ledgerDraft, setLedgerDraft] = useState<LedgerFilters>(ledgerFilters);
  const [ledgerModalOpen, setLedgerModalOpen] = useState(false);
  const [ledger, setLedger] = useState<LedgerData | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const [invoiceType, setInvoiceType] = useState<'AR' | 'AP'>('AR');
  const [invoices, setInvoices] = useState<FatInvoice[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [invoiceFilters, setInvoiceFilters] = useState({ status: '', month: thisMonthIso(), from: '', to: '', q: '' });
  const [invoiceFilterDraft, setInvoiceFilterDraft] = useState(invoiceFilters);
  const [invoiceFilterOpen, setInvoiceFilterOpen] = useState(false);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [invoiceHeader, setInvoiceHeader] = useState({ invoiceNo: '', date: todayWitaIso(), dueDate: '', partnerName: '', refDoOrPo: '', taxRate: '0', notes: '' });
  const [invoiceItems, setInvoiceItems] = useState<InvoiceItemDraft[]>([]);
  const [invoiceSaving, setInvoiceSaving] = useState(false);
  const [sources, setSources] = useState<SourceRow[]>([]);
  const [sourceRef, setSourceRef] = useState('');
  const [paymentModal, setPaymentModal] = useState<{ invoice: FatInvoice; date: string; method: string; cashAccountId: string; amount: string; notes: string } | null>(null);
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [voidModal, setVoidModal] = useState<FatInvoice | null>(null);
  const [voidBusy, setVoidBusy] = useState(false);
  const [taxRecords, setTaxRecords] = useState<FatTaxRecordView[]>([]);
  const [taxLoading, setTaxLoading] = useState(false);
  const [taxFilters, setTaxFilters] = useState({ taxType: '', status: '', month: thisMonthIso(), from: '', to: '', q: '' });
  const [taxFilterDraft, setTaxFilterDraft] = useState(taxFilters);
  const [taxFilterOpen, setTaxFilterOpen] = useState(false);
  const [taxEditModal, setTaxEditModal] = useState<FatTaxRecordView | null>(null);
  const [taxEditDraft, setTaxEditDraft] = useState({ nsfp: '', taxDate: '', status: 'DRAFT', notes: '' });
  const [taxSaving, setTaxSaving] = useState(false);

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

  const ledgerAccountLabel = useMemo(() => {
    if (!ledgerFilters.accountId) return null;
    const acc = accounts.find((a) => String(a.id) === ledgerFilters.accountId);
    return acc ? `${acc.code} — ${acc.name}` : ledgerFilters.accountId;
  }, [accounts, ledgerFilters.accountId]);
  const ledgerPeriodLabel = ledgerFilters.from || ledgerFilters.to
    ? `${ledgerFilters.from || '(awal)'} s/d ${ledgerFilters.to || '(akhir)'}`
    : ledgerFilters.month || 'Semua Periode';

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

  function openLedgerFilter() {
    setLedgerDraft(ledgerFilters);
    setLedgerModalOpen(true);
  }
  async function loadLedger(filters: LedgerFilters = ledgerFilters) {
    setLedgerLoading(true);
    try {
      const qs = new URLSearchParams({ month: filters.month });
      if (filters.from) qs.set('from', filters.from);
      if (filters.to) qs.set('to', filters.to);
      if (filters.accountId) qs.set('accountId', filters.accountId);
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
  function confirmLedgerFilter() {
    setLedgerFilters(ledgerDraft);
    setLedgerModalOpen(false);
    setView('ledger');
    void loadLedger(ledgerDraft);
  }

  async function loadInvoices(type: 'AR' | 'AP' = invoiceType, filters = invoiceFilters) {
    setInvoicesLoading(true);
    try {
      const qs = new URLSearchParams({ type });
      if (filters.status) qs.set('status', filters.status);
      if (filters.from) qs.set('from', filters.from);
      if (filters.to) qs.set('to', filters.to);
      if (!filters.from && !filters.to && filters.month) qs.set('month', filters.month);
      if (filters.q) qs.set('q', filters.q);
      const res = await fetch(`${apiBase}/invoices?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || `Gagal memuat faktur (${res.status}).`);
      setInvoices(json.rows ?? []);
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Gagal memuat faktur.');
      setInvoices([]);
    } finally {
      setInvoicesLoading(false);
    }
  }

  async function loadSources(type: 'AR' | 'AP') {
    try {
      const res = await fetch(`${apiBase}/sources?type=${type}`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      setSources(res.ok && json?.ok ? (json.rows ?? []) : []);
    } catch {
      setSources([]);
    }
  }

  function openCreateInvoice(type: 'AR' | 'AP') {
    setInvoiceType(type);
    setInvoiceHeader({ invoiceNo: '', date: todayWitaIso(), dueDate: '', partnerName: '', refDoOrPo: '', taxRate: '0', notes: '' });
    setInvoiceItems([]);
    setSourceRef('');
    setInvoiceModalOpen(true);
    void loadSources(type);
  }

  async function pullSource(ref: string) {
    setSourceRef(ref);
    if (!ref) return;
    const src = sources.find((s) => s.ref === ref);
    setInvoiceHeader((prev) => ({ ...prev, refDoOrPo: ref, partnerName: src?.partnerName || prev.partnerName }));
    try {
      const res = await fetch(`${apiBase}/sources?type=${invoiceType}&ref=${encodeURIComponent(ref)}`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok) {
        setInvoiceItems((json.items ?? []).map((it: any) => ({
          key: makeKey(),
          kodeBarang: String(it.kodeBarang ?? ''),
          namaBarang: String(it.namaBarang ?? ''),
          qty: String(it.qty ?? ''),
          unitPrice: String(it.unitPrice ?? ''),
        })));
        if (json.partnerName && !src?.partnerName) setInvoiceHeader((prev) => ({ ...prev, partnerName: String(json.partnerName) }));
      }
    } catch {
      // non-blocking
    }
  }

  const invoiceTotals = useMemo(() => {
    const subtotal = invoiceItems.reduce((a, it) => a + Math.max(0, toNum(it.qty)) * Math.max(0, toNum(it.unitPrice)), 0);
    const taxRate = Math.max(0, toNum(invoiceHeader.taxRate));
    const taxAmount = Math.round(((subtotal * taxRate) / 100 + Number.EPSILON) * 100) / 100;
    return { subtotal, taxRate, taxAmount, total: subtotal + taxAmount };
  }, [invoiceItems, invoiceHeader.taxRate]);

  function updateInvoiceItem(key: string, patch: Partial<InvoiceItemDraft>) {
    setInvoiceItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));
  }
  function addInvoiceItem() {
    setInvoiceItems((prev) => [...prev, { key: makeKey(), kodeBarang: '', namaBarang: '', qty: '', unitPrice: '' }]);
  }
  function removeInvoiceItem(key: string) {
    setInvoiceItems((prev) => prev.filter((it) => it.key !== key));
  }

  async function saveInvoice() {
    if (invoiceSaving) return;
    const items = invoiceItems.filter((it) => toNum(it.qty) > 0);
    if (items.length === 0) { pushToast('error', 'Minimal 1 item dengan qty > 0.'); return; }
    setInvoiceSaving(true);
    try {
      await postJson(`${apiBase}/invoices`, 'POST', {
        type: invoiceType,
        invoiceNo: invoiceHeader.invoiceNo.trim() || undefined,
        date: invoiceHeader.date,
        dueDate: invoiceHeader.dueDate || undefined,
        partnerName: invoiceHeader.partnerName.trim() || undefined,
        refDoOrPo: invoiceHeader.refDoOrPo.trim() || undefined,
        taxRate: invoiceTotals.taxRate,
        notes: invoiceHeader.notes.trim() || undefined,
        items: items.map((it) => ({ kodeBarang: it.kodeBarang || undefined, namaBarang: it.namaBarang || undefined, qty: toNum(it.qty), unitPrice: toNum(it.unitPrice) })),
      });
      pushToast('success', 'Faktur berhasil dibuat.');
      setInvoiceModalOpen(false);
      await loadInvoices();
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Gagal menyimpan faktur.');
    } finally {
      setInvoiceSaving(false);
    }
  }

  async function savePayment() {
    if (!paymentModal || paymentSaving) return;
    const amount = toNum(paymentModal.amount);
    if (amount <= 0) { pushToast('error', 'Nominal pelunasan harus lebih dari 0.'); return; }
    setPaymentSaving(true);
    try {
      await postJson(`${apiBase}/payments`, 'POST', {
        invoiceId: paymentModal.invoice.id,
        date: paymentModal.date,
        method: paymentModal.method,
        cashAccountId: paymentModal.cashAccountId ? Number(paymentModal.cashAccountId) : undefined,
        amount,
        notes: paymentModal.notes.trim() || undefined,
      });
      pushToast('success', 'Pelunasan berhasil dicatat.');
      setPaymentModal(null);
      await loadInvoices();
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Gagal menyimpan pelunasan.');
    } finally {
      setPaymentSaving(false);
    }
  }

  async function voidInvoice() {
    if (!voidModal || voidBusy) return;
    setVoidBusy(true);
    try {
      await postJson(`${apiBase}/invoices/${voidModal.id}`, 'PATCH', { action: 'VOID' });
      pushToast('success', 'Faktur di-VOID.');
      setVoidModal(null);
      await loadInvoices();
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Gagal membatalkan faktur.');
    } finally {
      setVoidBusy(false);
    }
  }

  async function loadTax(filters = taxFilters) {
    setTaxLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filters.taxType) qs.set('taxType', filters.taxType);
      if (filters.status) qs.set('status', filters.status);
      if (filters.from) qs.set('from', filters.from);
      if (filters.to) qs.set('to', filters.to);
      if (!filters.from && !filters.to && filters.month) qs.set('month', filters.month);
      if (filters.q) qs.set('q', filters.q);
      const res = await fetch(`${apiBase}/tax?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || `Gagal memuat pajak (${res.status}).`);
      setTaxRecords(json.rows ?? []);
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Gagal memuat data pajak.');
      setTaxRecords([]);
    } finally {
      setTaxLoading(false);
    }
  }

  function openTaxEdit(r: FatTaxRecordView) {
    setTaxEditModal(r);
    setTaxEditDraft({ nsfp: r.nsfp || '', taxDate: r.taxDate || '', status: r.status || 'DRAFT', notes: r.notes || '' });
  }

  async function saveTaxEdit() {
    if (!taxEditModal || taxSaving) return;
    setTaxSaving(true);
    try {
      await postJson(`${apiBase}/tax/${taxEditModal.id}`, 'PATCH', {
        nsfp: taxEditDraft.nsfp.trim(),
        taxDate: taxEditDraft.taxDate || undefined,
        status: taxEditDraft.status,
        notes: taxEditDraft.notes.trim(),
      });
      pushToast('success', 'Data pajak diperbarui.');
      setTaxEditModal(null);
      await loadTax();
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Gagal menyimpan data pajak.');
    } finally {
      setTaxSaving(false);
    }
  }

  function exportTaxCsv() {
    downloadCsv(
      `efaktur_${entity.toLowerCase()}_${taxFilters.month || 'semua'}.csv`,
      ['FK', 'Kode Transaksi', 'No Seri Faktur Pajak', 'Tanggal Faktur', 'NPWP Pembeli', 'Nama Pembeli', 'DPP', 'PPN', 'Status'],
      taxRecords.map((t) => [
        'FK',
        t.invoiceType === 'AR' ? '01' : '02',
        t.nsfp || '',
        t.taxDate || '',
        '',
        t.partnerName || '',
        t.dppAmount,
        t.taxAmount,
        t.status,
      ])
    );
    pushToast('success', 'Export CSV e-Faktur berhasil diunduh.');
  }

  const cashAccountOptions = useMemo<SearchableOption[]>(
    () => accounts.filter((a) => a.isActive && a.category === 'ASSET').map((a) => ({ value: String(a.id), label: `${a.code} — ${a.name}`, keywords: `${a.code} ${a.name}` })),
    [accounts]
  );
  const invoiceSourceOptions = useMemo<SearchableOption[]>(
    () => sources.map((s) => ({ value: s.ref, label: s.ref, subLabel: `${s.partnerName || '-'} · ${s.date || '-'}`, keywords: `${s.ref} ${s.partnerName || ''}` })),
    [sources]
  );

  const viewLabel = view === 'accounts' ? 'Daftar Akun (CoA)' : view === 'journals' ? 'Jurnal Umum' : view === 'ledger' ? 'Buku Besar & Neraca Saldo' : view === 'ar' ? 'Faktur Penjualan (AR)' : view === 'ap' ? 'Faktur Pembelian (AP)' : view === 'tax' ? 'Perpajakan (PPN & PPh)' : '';

  return (
    <section style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        {view !== 'menu' && (
          <button type="button" style={buttonGhost} onClick={() => setView('menu')}>← Kembali</button>
        )}
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-main)' }}>
          FAT / Akuntansi{view !== 'menu' ? ` / ${viewLabel}` : ''}
        </div>
        <span style={{ fontSize: 10, fontWeight: 800, color, background: 'var(--surface)7ed', border: '1px solid var(--brand-border)', borderRadius: 999, padding: '2px 8px' }}>{entityLabel}</span>
        <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-subtle)' }}>{user.namaLengkap}</span>
      </div>

      {view === 'menu' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
          {FAT_MENU.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => {
                if (m.key === 'ledger') openLedgerFilter();
                else if (m.key === 'ar' || m.key === 'ap') {
                  const type = m.key === 'ar' ? 'AR' : 'AP';
                  setInvoiceType(type);
                  setView(m.key);
                  void loadInvoices(type, invoiceFilters);
                } else if (m.key === 'tax') {
                  setView('tax');
                  void loadTax(taxFilters);
                } else setView(m.key);
              }}
              style={{ ...panel, textAlign: 'left', cursor: 'pointer', display: 'grid', gap: 8, border: '1px solid rgba(226,232,240,0.9)' }}
            >
              <span style={iconBox(color)}><FatIcon name={m.icon} size={20} /></span>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{m.label}</div>
              <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{m.desc}</div>
              <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-subtle)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {m.key === 'accounts' ? `${accounts.length} akun` : m.key === 'journals' ? `${journals.length} jurnal` : m.key === 'ar' || m.key === 'ap' ? 'Faktur & pelunasan' : m.key === 'tax' ? 'PPN & PPh' : 'Per akun'}
              </div>
            </button>
          ))}
        </div>
      )}

      {view === 'accounts' && (
        <div style={panel}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 10 }}>
            <label style={{ ...filterLabel, flex: 1, minWidth: 220, maxWidth: 360 }}>
              Pencarian akun
              <input style={inputStyle} value={accountQ} onChange={(e) => setAccountQ(e.target.value)} placeholder="Cari kode / nama / kategori..." />
            </label>
            <button type="button" style={buttonGhost} onClick={() => setCoaImportOpen(true)}>Import CoA</button>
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
                        <button type="button" style={{ ...smallBtn(a.isActive ? 'var(--danger)' : 'var(--success)'), color: a.isActive ? 'var(--danger)' : 'var(--success)' }} onClick={() => void toggleAccountActive(a)} disabled={busy}>{a.isActive ? 'Nonaktifkan' : 'Aktifkan'}</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {view === 'journals' && (
        <div style={panel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>Jurnal Umum</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" style={buttonGhost} onClick={() => setJournalImportOpen(true)}>Import Jurnal</button>
              <button type="button" style={buttonPrimary(color)} onClick={openCreateJournal}>+ Buat Jurnal</button>
            </div>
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
                        {j.status === 'DRAFT' && <button type="button" style={smallBtn('var(--success)')} onClick={() => setJournalAction({ row: j, action: 'POST' })} disabled={busy}>Posting</button>}
                        {j.status !== 'VOID' && <button type="button" style={{ ...smallBtn('var(--danger)'), color: 'var(--danger)' }} onClick={() => setJournalAction({ row: j, action: 'VOID' })} disabled={busy}>Void</button>}
                        {j.status === 'VOID' && <span style={{ color: 'var(--text-subtle)', fontSize: 12 }}>-</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {view === 'ledger' && (
        <div style={panel}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
            {[
              entityLabel,
              ledgerAccountLabel ? `Akun: ${ledgerAccountLabel}` : 'Akun: Semua',
              ledgerPeriodLabel,
            ].map((c, idx) => (
              <span key={`${c}-${idx}`} style={chipStyle}>{c}</span>
            ))}
            <button type="button" style={{ ...buttonGhost, minHeight: 30, padding: '4px 10px', fontSize: 12 }} onClick={openLedgerFilter}>Ubah Filter</button>
          </div>

          {ledgerLoading ? (
            <div style={{ padding: '18px 8px', color: 'var(--text-subtle)', fontSize: 13 }}>Memuat buku besar...</div>
          ) : !ledger ? (
            <div style={{ padding: '18px 8px', color: 'var(--text-subtle)', fontSize: 13 }}>Belum ada data. Klik Ubah Filter lalu Tampilkan.</div>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {ledger.account && (
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 12, color: 'var(--text-muted)' }}>
                  <span>Akun: <b style={{ color: 'var(--text-main)' }}>{ledger.account.code} — {ledger.account.name}</b></span>
                  <span>Saldo Awal: <b style={{ color: 'var(--text-main)' }}>{fmtNum(ledger.openingBalance)}</b></span>
                  <span>Total Debit: <b style={{ color: 'var(--success)' }}>{fmtRupiah(ledger.totals.debit)}</b></span>
                  <span>Total Kredit: <b style={{ color: '#D97706' }}>{fmtRupiah(ledger.totals.credit)}</b></span>
                </div>
              )}
              <div style={{ overflowX: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 10 }}>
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
                <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)', marginBottom: 8 }}>Neraca Saldo (s.d. akhir periode)</div>
                <div style={{ overflowX: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 10 }}>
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

      {(view === 'ar' || view === 'ap') && (
        <div style={panel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{view === 'ar' ? 'Faktur Penjualan (AR)' : 'Faktur Pembelian (AP)'}</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" style={buttonGhost} onClick={() => { setInvoiceFilterDraft(invoiceFilters); setInvoiceFilterOpen(true); }}>Filter</button>
              <button type="button" style={buttonGhost} onClick={() => setInvoiceImportOpen(true)}>Import Faktur</button>
              <button type="button" style={buttonGhost} onClick={() => setPaymentImportOpen(true)}>Import Pelunasan</button>
              <button type="button" style={buttonPrimary(color)} onClick={() => openCreateInvoice(view === 'ar' ? 'AR' : 'AP')}>+ Buat Faktur</button>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
            {[
              `Tipe: ${invoiceType}`,
              invoiceFilters.status ? `Status: ${invoiceFilters.status}` : 'Status: Semua',
              invoiceFilters.from || invoiceFilters.to ? `${invoiceFilters.from || '(awal)'} s/d ${invoiceFilters.to || '(akhir)'}` : invoiceFilters.month || 'Semua Periode',
              invoiceFilters.q ? `Cari: ${invoiceFilters.q}` : null,
            ].filter((c): c is string => Boolean(c)).map((c, idx) => (
              <span key={`${c}-${idx}`} style={chipStyle}>{c}</span>
            ))}
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={tableStyle}>
              <thead><tr><th style={th}>No Faktur</th><th style={th}>Tanggal</th><th style={th}>Partner</th><th style={th}>Ref DO/PO</th><th style={{ ...th, textAlign: 'right' }}>Total</th><th style={{ ...th, textAlign: 'right' }}>Dibayar</th><th style={th}>Status</th><th style={th}>Aksi</th></tr></thead>
              <tbody>
                {invoicesLoading ? <tr><td style={td} colSpan={8}>Memuat faktur...</td></tr> : invoices.length === 0 ? <tr><td style={td} colSpan={8}>Belum ada faktur.</td></tr> : invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td style={{ ...td, fontWeight: 700 }}>
                      <div>{inv.invoiceNo}</div>
                      {inv.journalNo ? (
                        <div style={{ marginTop: 3, fontSize: 10, fontWeight: 700, color: '#0B419C', background: 'var(--brand-soft)', border: '1px solid var(--brand-border)', borderRadius: 999, padding: '1px 7px', display: 'inline-block' }}>{inv.journalNo}</div>
                      ) : null}
                    </td>
                    <td style={td}>{inv.date}</td>
                    <td style={{ ...td, whiteSpace: 'normal' }}>{inv.partnerName || '-'}</td>
                    <td style={td}>{inv.refDoOrPo || '-'}</td>
                    <td style={numTd}>{fmtRupiah(inv.totalAmount)}</td>
                    <td style={numTd}>{fmtRupiah(inv.paidAmount)}</td>
                    <td style={td}><StatusPill status={inv.status} /></td>
                    <td style={td}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {inv.status !== 'PAID' && inv.status !== 'VOID' && (
                          <button type="button" style={smallBtn(color)} onClick={() => setPaymentModal({ invoice: inv, date: todayWitaIso(), method: 'TRANSFER', cashAccountId: '', amount: String(Math.max(0, inv.totalAmount - inv.paidAmount)), notes: '' })}>Pelunasan</button>
                        )}
                        {inv.status !== 'VOID' && inv.paidAmount <= 0 && (
                          <button type="button" style={{ ...smallBtn('var(--danger)'), color: 'var(--danger)' }} onClick={() => setVoidModal(inv)}>Void</button>
                        )}
                        {inv.status !== 'VOID' && (
                          <a href={`/fat/print/${entity.toLowerCase()}/${inv.id}`} target="_blank" rel="noreferrer" style={{ ...buttonGhost, minHeight: 32, padding: '4px 10px', fontSize: 12, textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>Cetak</a>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {view === 'tax' && (
        <div style={panel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>Perpajakan (PPN &amp; PPh)</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" style={buttonGhost} onClick={() => { setTaxFilterDraft(taxFilters); setTaxFilterOpen(true); }}>Filter</button>
              <button type="button" style={buttonGhost} onClick={() => setTaxImportOpen(true)}>Import Pajak / NSFP</button>
              <button type="button" style={buttonGhost} onClick={exportTaxCsv} disabled={taxRecords.length === 0}>Export CSV (Format e-Faktur)</button>
              <ExportGsheetButton
                entity={entity}
                report="fat_tax"
                filters={{ month: taxFilters.month }}
                disabled={taxRecords.length === 0}
                style={buttonGhost}
                onToast={pushToast}
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
            {[
              taxFilters.taxType || 'Semua Tipe Pajak',
              taxFilters.status || 'Semua Status',
              taxFilters.from || taxFilters.to ? `${taxFilters.from || '(awal)'} s/d ${taxFilters.to || '(akhir)'}` : taxFilters.month || 'Semua Periode',
              taxFilters.q ? `Cari: ${taxFilters.q}` : null,
            ].filter((c): c is string => Boolean(c)).map((c, idx) => (
              <span key={`${c}-${idx}`} style={chipStyle}>{c}</span>
            ))}
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={tableStyle}>
              <thead><tr><th style={th}>No Faktur</th><th style={th}>Partner</th><th style={th}>Tipe Pajak</th><th style={th}>NSFP</th><th style={th}>Tanggal</th><th style={{ ...th, textAlign: 'right' }}>DPP</th><th style={{ ...th, textAlign: 'right' }}>Tarif</th><th style={{ ...th, textAlign: 'right' }}>Pajak</th><th style={th}>Status</th><th style={th}>Aksi</th></tr></thead>
              <tbody>
                {taxLoading ? <tr><td style={td} colSpan={10}>Memuat data pajak...</td></tr> : taxRecords.length === 0 ? <tr><td style={td} colSpan={10}>Belum ada catatan pajak.</td></tr> : taxRecords.map((t) => (
                  <tr key={t.id}>
                    <td style={{ ...td, fontWeight: 700 }}>{t.invoiceNo}<div style={{ fontSize: 10, color: 'var(--text-subtle)', fontWeight: 600 }}>{t.invoiceDate} · {t.invoiceType}</div></td>
                    <td style={td}>{t.partnerName || '-'}</td>
                    <td style={td}>{t.taxType}</td>
                    <td style={td}>{t.nsfp || '-'}</td>
                    <td style={td}>{t.taxDate || '-'}</td>
                    <td style={numTd}>{fmtRupiah(t.dppAmount)}</td>
                    <td style={numTd}>{fmtNum(t.taxRate)}%</td>
                    <td style={numTd}>{fmtRupiah(t.taxAmount)}</td>
                    <td style={td}><StatusPill status={t.status} /></td>
                    <td style={td}><button type="button" style={smallBtn(color)} onClick={() => openTaxEdit(t)}>Edit NSFP</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
            <Field label="Periode"><input style={inputStyle} value={journalHeader.date.slice(0, 7)} disabled /></Field>
            <Field label="Deskripsi"><input style={inputStyle} value={journalHeader.description} onChange={(e) => setJournalHeader({ ...journalHeader, description: e.target.value })} /></Field>
            <Field label="Source Type (opsional)"><input style={inputStyle} value={journalHeader.sourceType} onChange={(e) => setJournalHeader({ ...journalHeader, sourceType: e.target.value })} placeholder="Contoh: MANUAL" /></Field>
            <Field label="Source ID (opsional)"><input style={inputStyle} value={journalHeader.sourceId} onChange={(e) => setJournalHeader({ ...journalHeader, sourceId: e.target.value })} /></Field>
          </div>

          <div style={{ overflowX: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 10 }}>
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
              <span style={{ color: 'var(--success)' }}>Debit: {fmtRupiah(journalTotals.debit)}</span>
              <span style={{ color: '#D97706' }}>Kredit: {fmtRupiah(journalTotals.credit)}</span>
              <span style={{ color: journalTotals.balanced ? 'var(--success)' : 'var(--danger)' }}>{journalTotals.balanced ? 'Seimbang' : 'Belum seimbang'}</span>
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
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          {journalAction?.action === 'POST' ? 'Jurnal akan diposting dan masuk ke Buku Besar / Neraca Saldo.' : 'Jurnal akan di-VOID dan tidak dihitung di Buku Besar.'}
        </div>
      </DialogModal>

      <DialogModal
        open={ledgerModalOpen}
        title="Parameter Buku Besar"
        description="Pilih akun dan rentang periode sebelum menampilkan mutasi."
        cancelLabel="Batal"
        confirmLabel="Tampilkan"
        onClose={() => setLedgerModalOpen(false)}
        onConfirm={confirmLedgerFilter}
        busy={ledgerLoading}
        maxWidth={720}
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <label style={{ ...filterLabel }}>
            Akun
            <SearchableSelect value={ledgerDraft.accountId} onChange={(v) => setLedgerDraft({ ...ledgerDraft, accountId: v })} options={accountOptions} placeholder="Cari kode / nama akun..." allowManual={false} emptyText="Akun tidak ditemukan" />
          </label>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label style={filterLabel}>Bulan<input style={{ ...inputStyle, width: 145 }} type="month" value={ledgerDraft.month} onChange={(e) => setLedgerDraft({ ...ledgerDraft, month: e.target.value })} /></label>
            <label style={filterLabel}>Dari<input style={{ ...inputStyle, width: 140 }} type="date" value={ledgerDraft.from} onChange={(e) => setLedgerDraft({ ...ledgerDraft, from: e.target.value })} /></label>
            <label style={filterLabel}>Sampai<input style={{ ...inputStyle, width: 140 }} type="date" value={ledgerDraft.to} onChange={(e) => setLedgerDraft({ ...ledgerDraft, to: e.target.value })} /></label>
            <button type="button" style={{ ...buttonGhost, ...(ledgerDraft.from || ledgerDraft.to ? { borderColor: color, color, background: 'var(--surface)7ed' } : {}) }} onClick={() => setLedgerDraft({ ...ledgerDraft, from: '', to: '' })}>Semua Periode</button>
          </div>
        </div>
      </DialogModal>

      <DialogModal
        open={invoiceFilterOpen}
        title="Filter Faktur"
        cancelLabel="Batal"
        confirmLabel="Terapkan"
        onClose={() => setInvoiceFilterOpen(false)}
        onConfirm={() => { setInvoiceFilters(invoiceFilterDraft); setInvoiceFilterOpen(false); void loadInvoices(invoiceType, invoiceFilterDraft); }}
        maxWidth={720}
      >
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={filterLabel}>
            Status
            <select style={{ ...inputStyle, width: 170 }} value={invoiceFilterDraft.status} onChange={(e) => setInvoiceFilterDraft({ ...invoiceFilterDraft, status: e.target.value })}>
              <option value="">Semua Status</option>
              {['UNPAID', 'PARTIAL', 'PAID', 'VOID'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label style={filterLabel}>Bulan<input style={{ ...inputStyle, width: 145 }} type="month" value={invoiceFilterDraft.month} onChange={(e) => setInvoiceFilterDraft({ ...invoiceFilterDraft, month: e.target.value })} /></label>
          <label style={filterLabel}>Dari<input style={{ ...inputStyle, width: 140 }} type="date" value={invoiceFilterDraft.from} onChange={(e) => setInvoiceFilterDraft({ ...invoiceFilterDraft, from: e.target.value })} /></label>
          <label style={filterLabel}>Sampai<input style={{ ...inputStyle, width: 140 }} type="date" value={invoiceFilterDraft.to} onChange={(e) => setInvoiceFilterDraft({ ...invoiceFilterDraft, to: e.target.value })} /></label>
          <label style={{ ...filterLabel, flex: 1, minWidth: 200 }}>
            Pencarian
            <input style={inputStyle} value={invoiceFilterDraft.q} onChange={(e) => setInvoiceFilterDraft({ ...invoiceFilterDraft, q: e.target.value })} placeholder="No faktur / partner / ref..." />
          </label>
        </div>
      </DialogModal>

      <DialogModal
        open={invoiceModalOpen}
        title={`Buat Faktur ${invoiceType === 'AR' ? 'Penjualan (AR)' : 'Pembelian (AP)'}`}
        description="Tarik dari sumber DO/PO atau isi manual."
        confirmLabel={invoiceSaving ? 'Menyimpan...' : 'Simpan Faktur'}
        cancelLabel="Batal"
        onClose={() => !invoiceSaving && setInvoiceModalOpen(false)}
        onConfirm={() => void saveInvoice()}
        busy={invoiceSaving}
        maxWidth={980}
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={formGrid}>
            <Field label="Tarik dari Sumber">
              <SearchableSelect value={sourceRef} onChange={(v) => void pullSource(v)} options={invoiceSourceOptions} placeholder={invoiceType === 'AR' ? 'Pilih No DO...' : 'Pilih No PO...'} allowManual={false} emptyText="Sumber tidak ditemukan" />
            </Field>
            <Field label="No Faktur (opsional)"><input style={inputStyle} value={invoiceHeader.invoiceNo} onChange={(e) => setInvoiceHeader({ ...invoiceHeader, invoiceNo: e.target.value })} placeholder="Otomatis jika kosong" /></Field>
            <Field label="Tanggal"><input style={inputStyle} type="date" value={invoiceHeader.date} onChange={(e) => setInvoiceHeader({ ...invoiceHeader, date: e.target.value })} /></Field>
            <Field label="Jatuh Tempo"><input style={inputStyle} type="date" value={invoiceHeader.dueDate} onChange={(e) => setInvoiceHeader({ ...invoiceHeader, dueDate: e.target.value })} /></Field>
            <Field label="Partner / Nama"><input style={inputStyle} value={invoiceHeader.partnerName} onChange={(e) => setInvoiceHeader({ ...invoiceHeader, partnerName: e.target.value })} /></Field>
            <Field label="Ref DO/PO"><input style={inputStyle} value={invoiceHeader.refDoOrPo} onChange={(e) => setInvoiceHeader({ ...invoiceHeader, refDoOrPo: e.target.value })} /></Field>
            <Field label="Pajak (%)"><input style={inputStyle} type="number" min={0} max={100} step="any" value={invoiceHeader.taxRate} onChange={(e) => setInvoiceHeader({ ...invoiceHeader, taxRate: e.target.value })} /></Field>
            <Field label="Catatan"><input style={inputStyle} value={invoiceHeader.notes} onChange={(e) => setInvoiceHeader({ ...invoiceHeader, notes: e.target.value })} /></Field>
          </div>

          <div style={{ overflowX: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 10 }}>
            <table style={tableStyle}>
              <thead><tr><th style={th}>SKU</th><th style={th}>Nama Barang</th><th style={{ ...th, textAlign: 'right' }}>Qty</th><th style={{ ...th, textAlign: 'right' }}>Harga</th><th style={{ ...th, textAlign: 'right' }}>Subtotal</th><th style={th}>Aksi</th></tr></thead>
              <tbody>
                {invoiceItems.length === 0 ? <tr><td style={td} colSpan={6}>Belum ada item. Tarik dari sumber atau tambah manual.</td></tr> : invoiceItems.map((it) => (
                  <tr key={it.key}>
                    <td style={td}><input style={inputStyle} value={it.kodeBarang} onChange={(e) => updateInvoiceItem(it.key, { kodeBarang: e.target.value })} /></td>
                    <td style={td}><input style={inputStyle} value={it.namaBarang} onChange={(e) => updateInvoiceItem(it.key, { namaBarang: e.target.value })} /></td>
                    <td style={td}><input style={{ ...inputStyle, width: 100 }} type="number" min={0} step="any" value={it.qty} onChange={(e) => updateInvoiceItem(it.key, { qty: e.target.value })} /></td>
                    <td style={td}><input style={{ ...inputStyle, width: 120 }} type="number" min={0} step="any" value={it.unitPrice} onChange={(e) => updateInvoiceItem(it.key, { unitPrice: e.target.value })} /></td>
                    <td style={numTd}>{fmtRupiah(toNum(it.qty) * toNum(it.unitPrice))}</td>
                    <td style={td}><button type="button" style={{ ...buttonGhost, minHeight: 32, padding: '4px 10px' }} onClick={() => removeInvoiceItem(it.key)}>×</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" style={buttonGhost} onClick={addInvoiceItem}>+ Tambah Item</button>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12, fontWeight: 700 }}>
              <span>Subtotal: {fmtRupiah(invoiceTotals.subtotal)}</span>
              <span>Pajak: {fmtRupiah(invoiceTotals.taxAmount)}</span>
              <span style={{ color }}>Total: {fmtRupiah(invoiceTotals.total)}</span>
            </div>
          </div>
        </div>
      </DialogModal>

      <DialogModal
        open={!!paymentModal}
        title="Catat Pelunasan"
        description={paymentModal ? `${paymentModal.invoice.invoiceNo} · sisa ${fmtRupiah(Math.max(0, paymentModal.invoice.totalAmount - paymentModal.invoice.paidAmount))}` : undefined}
        confirmLabel={paymentSaving ? 'Menyimpan...' : 'Simpan Pelunasan'}
        cancelLabel="Batal"
        onClose={() => !paymentSaving && setPaymentModal(null)}
        onConfirm={() => void savePayment()}
        busy={paymentSaving}
        maxWidth={720}
      >
        {paymentModal && (
          <div style={formGrid}>
            <Field label="Tanggal"><input style={inputStyle} type="date" value={paymentModal.date} onChange={(e) => setPaymentModal({ ...paymentModal, date: e.target.value })} /></Field>
            <Field label="Metode">
              <select style={inputStyle} value={paymentModal.method} onChange={(e) => setPaymentModal({ ...paymentModal, method: e.target.value })}>
                {['CASH', 'TRANSFER', 'GIRO'].map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Akun Kas/Bank">
              <SearchableSelect value={paymentModal.cashAccountId} onChange={(v) => setPaymentModal({ ...paymentModal, cashAccountId: v })} options={cashAccountOptions} placeholder="Pilih akun kas/bank..." allowManual={false} emptyText="Akun tidak ditemukan" />
            </Field>
            <Field label="Nominal"><input style={inputStyle} type="number" min={0} step="any" value={paymentModal.amount} onChange={(e) => setPaymentModal({ ...paymentModal, amount: e.target.value })} /></Field>
            <Field label="Catatan"><input style={inputStyle} value={paymentModal.notes} onChange={(e) => setPaymentModal({ ...paymentModal, notes: e.target.value })} /></Field>
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={!!voidModal}
        title="Void Faktur"
        description={voidModal ? `Void faktur ${voidModal.invoiceNo}? Faktur tidak dapat di-void jika sudah ada pembayaran.` : undefined}
        confirmLabel={voidBusy ? 'Memproses...' : 'Void Faktur'}
        cancelLabel="Batal"
        onClose={() => !voidBusy && setVoidModal(null)}
        onConfirm={() => void voidInvoice()}
        busy={voidBusy}
        danger
        maxWidth={520}
      >
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Status faktur akan menjadi VOID dan tidak dihitung pada laporan aktif.</div>
      </DialogModal>

      <DialogModal
        open={taxFilterOpen}
        title="Filter Pajak"
        cancelLabel="Batal"
        confirmLabel="Terapkan"
        onClose={() => setTaxFilterOpen(false)}
        onConfirm={() => { setTaxFilters(taxFilterDraft); setTaxFilterOpen(false); void loadTax(taxFilterDraft); }}
        maxWidth={720}
      >
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={filterLabel}>
            Tipe Pajak
            <select style={{ ...inputStyle, width: 180 }} value={taxFilterDraft.taxType} onChange={(e) => setTaxFilterDraft({ ...taxFilterDraft, taxType: e.target.value })}>
              <option value="">Semua</option>
              {['PPN_KELUARAN', 'PPN_MASUKAN', 'PPH_21', 'PPH_23', 'PPH_4_2'].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label style={filterLabel}>
            Status
            <select style={{ ...inputStyle, width: 150 }} value={taxFilterDraft.status} onChange={(e) => setTaxFilterDraft({ ...taxFilterDraft, status: e.target.value })}>
              <option value="">Semua</option>
              {['DRAFT', 'REPORTED', 'VOID'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label style={filterLabel}>Bulan<input style={{ ...inputStyle, width: 145 }} type="month" value={taxFilterDraft.month} onChange={(e) => setTaxFilterDraft({ ...taxFilterDraft, month: e.target.value })} /></label>
          <label style={filterLabel}>Dari<input style={{ ...inputStyle, width: 140 }} type="date" value={taxFilterDraft.from} onChange={(e) => setTaxFilterDraft({ ...taxFilterDraft, from: e.target.value })} /></label>
          <label style={filterLabel}>Sampai<input style={{ ...inputStyle, width: 140 }} type="date" value={taxFilterDraft.to} onChange={(e) => setTaxFilterDraft({ ...taxFilterDraft, to: e.target.value })} /></label>
          <label style={{ ...filterLabel, flex: 1, minWidth: 200 }}>
            Pencarian
            <input style={inputStyle} value={taxFilterDraft.q} onChange={(e) => setTaxFilterDraft({ ...taxFilterDraft, q: e.target.value })} placeholder="NSFP / no faktur / partner..." />
          </label>
        </div>
      </DialogModal>

      <DialogModal
        open={!!taxEditModal}
        title="Edit NSFP / Status Pajak"
        description={taxEditModal ? `${taxEditModal.invoiceNo} · ${taxEditModal.taxType}` : undefined}
        confirmLabel={taxSaving ? 'Menyimpan...' : 'Simpan'}
        cancelLabel="Batal"
        onClose={() => !taxSaving && setTaxEditModal(null)}
        onConfirm={() => void saveTaxEdit()}
        busy={taxSaving}
        maxWidth={640}
      >
        {taxEditModal && (
          <div style={formGrid}>
            <Field label="NSFP"><input style={inputStyle} value={taxEditDraft.nsfp} onChange={(e) => setTaxEditDraft({ ...taxEditDraft, nsfp: e.target.value })} placeholder="000.000-00.00000000" /></Field>
            <Field label="Tanggal Pajak"><input style={inputStyle} type="date" value={taxEditDraft.taxDate} onChange={(e) => setTaxEditDraft({ ...taxEditDraft, taxDate: e.target.value })} /></Field>
            <Field label="Status">
              <select style={inputStyle} value={taxEditDraft.status} onChange={(e) => setTaxEditDraft({ ...taxEditDraft, status: e.target.value })}>
                {['DRAFT', 'REPORTED', 'VOID'].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="Catatan"><input style={inputStyle} value={taxEditDraft.notes} onChange={(e) => setTaxEditDraft({ ...taxEditDraft, notes: e.target.value })} /></Field>
          </div>
        )}
      </DialogModal>

      <ImportModal
        open={journalImportOpen}
        title="Import Jurnal Umum"
        description="Upload CSV/XLSX. Baris dikelompokkan berdasarkan group_key dan setiap grup wajib balance (debit = kredit > 0)."
        templateName="template_import_jurnal"
        templateHeaders={['group_key', 'tanggal', 'periode', 'deskripsi', 'kode_akun', 'debit', 'kredit', 'memo']}
        templateRows={[
          ['JU-001', todayWitaIso(), thisMonthIso(), 'Saldo awal kas', '1-1000', 1000000, 0, 'Kas awal'],
          ['JU-001', todayWitaIso(), thisMonthIso(), 'Saldo awal kas', '3-1000', 0, 1000000, 'Modal awal'],
        ]}
        onClose={() => setJournalImportOpen(false)}
        onImport={async (rows) => {
          const json = await postJson(`${apiBase}/journals/import`, 'POST', { rows });
          const s = json.summary ?? {};
          pushToast(s.failedGroups > 0 ? 'warning' : 'success', `Import jurnal: ${s.journals || 0} jurnal, ${s.lines || 0} baris, ${s.failedGroups || 0} grup gagal.`);
          await loadJournals();
          return {
            success: Number(s.journals) || 0,
            failed: Number(s.failedGroups) || 0,
            errors: Array.isArray(json.errors) ? json.errors.map((e: any) => `${e.group || `Baris ${e.row}`}: ${e.error}`) : [],
          };
        }}
      />

      <ImportModal
        open={coaImportOpen}
        title="Import Daftar Akun (CoA)"
        description="Upsert akun berdasarkan kode. Validasi kategori dan saldo normal."
        templateName="template_import_coa"
        templateHeaders={['code', 'name', 'category', 'parent_code', 'normal_balance', 'is_active']}
        templateRows={[['1-1000', 'Kas', 'ASSET', '', 'DEBIT', 1]]}
        onClose={() => setCoaImportOpen(false)}
        onImport={async (rows) => {
          const json = await postJson(`${apiBase}/accounts/import`, 'POST', { rows });
          const s = json.summary ?? {};
          pushToast(s.failed > 0 ? 'warning' : 'success', `Import CoA: ${s.success || 0} berhasil, ${s.failed || 0} gagal.`);
          await loadAccounts();
          return {
            success: Number(s.success) || 0,
            failed: Number(s.failed) || 0,
            errors: Array.isArray(json.errors) ? json.errors.map((e: any) => `Baris ${e.row} (${e.code || '-'}): ${e.error}`) : [],
          };
        }}
      />

      <ImportModal
        open={invoiceImportOpen}
        title={`Import Faktur ${invoiceType === 'AR' ? 'Penjualan (AR)' : 'Pembelian (AP)'}`}
        description="Satu group_key = satu faktur. Jurnal double-entry dibuat otomatis setelah faktur tersimpan."
        templateName={`template_import_faktur_${invoiceType.toLowerCase()}`}
        templateHeaders={['group_key', 'type', 'date', 'due_date', 'partner_name', 'ref_do_or_po', 'tax_rate', 'notes', 'kode_barang', 'nama_barang', 'qty', 'unit_price']}
        templateRows={[['INV-001', invoiceType, todayWitaIso(), '', 'Partner', `REF-${invoiceType}-001`, 11, '', 'SKU-001', 'Contoh Barang', 1, 10000]]}
        onClose={() => setInvoiceImportOpen(false)}
        onImport={async (rows) => {
          const json = await postJson(`${apiBase}/invoices/import`, 'POST', { rows, type: invoiceType });
          const s = json.summary ?? {};
          pushToast(s.failedGroups > 0 ? 'warning' : 'success', `Import faktur: ${s.invoices || 0} faktur, ${s.items || 0} item, ${s.failedGroups || 0} grup gagal.`);
          await loadInvoices();
          return {
            success: Number(s.invoices) || 0,
            failed: Number(s.failedGroups) || 0,
            errors: Array.isArray(json.errors) ? json.errors.map((e: any) => `${e.group || `Baris ${e.row}`}: ${e.error}`) : [],
          };
        }}
      />

      <ImportModal
        open={paymentImportOpen}
        title="Import Pelunasan Kas/Bank"
        description="Cocokkan invoice_no, validasi sisa tagihan, lalu buat pembayaran + jurnal otomatis."
        templateName="template_import_pelunasan"
        templateHeaders={['invoice_no', 'date', 'method', 'kode_akun_kas', 'amount', 'notes']}
        templateRows={[['INV/AR/EPIC/2026-12/001', todayWitaIso(), 'TRANSFER', '1-1100', 100000, 'Contoh pelunasan']]}
        onClose={() => setPaymentImportOpen(false)}
        onImport={async (rows) => {
          const json = await postJson(`${apiBase}/payments/import`, 'POST', { rows });
          const s = json.summary ?? {};
          pushToast(s.failed > 0 ? 'warning' : 'success', `Import pelunasan: ${s.success || 0} berhasil, ${s.failed || 0} gagal.`);
          await loadInvoices();
          return {
            success: Number(s.success) || 0,
            failed: Number(s.failed) || 0,
            errors: Array.isArray(json.errors) ? json.errors.map((e: any) => `Baris ${e.row} (${e.invoiceNo || '-'}): ${e.error}`) : [],
          };
        }}
      />

      <ImportModal
        open={taxImportOpen}
        title="Import Pajak / NSFP"
        description="Cocokkan invoice_no; PPN/NSFP yang sudah ada akan diperbarui, selain itu dibuat baru."
        templateName="template_import_pajak"
        templateHeaders={['invoice_no', 'tax_type', 'nsfp', 'tax_date', 'dpp_amount', 'tax_rate', 'tax_amount', 'status', 'notes']}
        templateRows={[['INV/AR/EPIC/2026-12/001', 'PPN_KELUARAN', '000.000-00.00000000', todayWitaIso(), 100000, 11, 11000, 'DRAFT', 'Contoh']]}
        onClose={() => setTaxImportOpen(false)}
        onImport={async (rows) => {
          const json = await postJson(`${apiBase}/tax/import`, 'POST', { rows });
          const s = json.summary ?? {};
          pushToast(s.failed > 0 ? 'warning' : 'success', `Import pajak: ${s.created || 0} baru, ${s.updated || 0} diperbarui, ${s.failed || 0} gagal.`);
          await loadTax();
          return {
            success: (Number(s.created) || 0) + (Number(s.updated) || 0),
            failed: Number(s.failed) || 0,
            errors: Array.isArray(json.errors) ? json.errors.map((e: any) => `Baris ${e.row} (${e.invoiceNo || '-'}): ${e.error}`) : [],
          };
        }}
      />
    </section>
  );
}

function iconBox(color: string): React.CSSProperties {
  return { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 38, height: 38, borderRadius: 10, background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)', color };
}
const filterLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 };
const numTd: React.CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const chipStyle: React.CSSProperties = { display: 'inline-block', padding: '3px 9px', borderRadius: 999, fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)' };
