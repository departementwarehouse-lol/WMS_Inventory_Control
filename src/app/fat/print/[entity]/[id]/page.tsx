import { notFound, redirect } from 'next/navigation';
import { asc, eq } from 'drizzle-orm';

import { getWarehouseDb } from '@/db';
import { fatInvoiceItems, fatInvoices, fatPayments } from '@/db/schema/warehouse';
import { canAccessEntity } from '@/lib/auth';
import { getCompanyProfile } from '@/lib/company-profile';
import { normalizeWarehouseEntity } from '@/lib/entity';
import { canAccessFat } from '@/lib/fat-access';
import { getSessionFromCookies } from '@/lib/server-auth';
import PrintToolbar from './PrintToolbar';

type PageProps = { params: Promise<{ entity: string; id: string }> };

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}
function fmtRupiah(n: number): string {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 2 }).format(Number.isFinite(n) ? n : 0);
}
function fmtNum(n: number): string {
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 }).format(Number.isFinite(n) ? n : 0);
}
function fmtDateId(iso: string | null | undefined): string {
  if (!iso) return '-';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(iso);
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  return `${Number(m[3])} ${months[Number(m[2]) - 1] || m[2]} ${m[1]}`;
}

export default async function FatInvoicePrintPage({ params }: PageProps) {
  const { entity: entityParam, id: idParam } = await params;
  const entity = normalizeWarehouseEntity(entityParam);
  if (!entity) notFound();

  const session = await getSessionFromCookies();
  if (!session) redirect(`/login?entity=${entity}`);
  if (!canAccessEntity(session, entity)) redirect('/login?error=Anda%20tidak%20memiliki%20akses%20ke%20entity%20ini');
  if (!canAccessFat(session.role)) redirect('/');

  const id = Number(idParam);
  if (!Number.isFinite(id)) notFound();

  const db = getWarehouseDb(entity);
  const invoiceRows = await db.select().from(fatInvoices).where(eq(fatInvoices.id, id)).limit(1);
  const invoice = invoiceRows[0];
  if (!invoice) notFound();

  const items = await db.select().from(fatInvoiceItems).where(eq(fatInvoiceItems.invoiceId, id)).orderBy(asc(fatInvoiceItems.id));
  const payments = await db.select().from(fatPayments).where(eq(fatPayments.invoiceId, id)).orderBy(asc(fatPayments.date), asc(fatPayments.id));

  const profile = getCompanyProfile(entity);
  const isAr = String(invoice.type).toUpperCase() === 'AR';
  const title = isAr ? 'FAKTUR PENJUALAN' : 'FAKTUR PEMBELIAN';
  const subtotal = toNum(invoice.subtotal);
  const taxAmount = toNum(invoice.taxAmount);
  const total = toNum(invoice.totalAmount);
  const paid = toNum(invoice.paidAmount);
  const remaining = Math.max(0, total - paid);

  return (
    <div style={{ background: '#f3f4f6', minHeight: '100vh', padding: '16px 0 40px', color: '#111827' }}>
      <PrintToolbar title={`${title} - ${invoice.invoiceNo}`} />

      <div className="print-sheet" style={{ width: '210mm', minHeight: '297mm', margin: '0 auto', background: '#fff', boxShadow: '0 8px 30px rgba(0,0,0,0.12)', padding: '14mm 14mm 16mm', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', borderBottom: '2px solid #111827', paddingBottom: 10, marginBottom: 14 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={profile.logoPath} alt={profile.shortName} style={{ width: 72, height: 72, objectFit: 'contain' }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 20, fontWeight: 800 }}>{profile.legalName}</div>
            <div style={{ fontSize: 11, lineHeight: 1.5, marginTop: 4 }}>{profile.address}</div>
            <div style={{ fontSize: 11, lineHeight: 1.5 }}>{profile.city}</div>
            <div style={{ fontSize: 11, lineHeight: 1.5 }}>Telp: {profile.phone} | Email: {profile.email}</div>
          </div>
          <div style={{ textAlign: 'right', fontSize: 11, minWidth: 180 }}>
            <div style={{ fontWeight: 700 }}>No. Faktur</div>
            <div>{invoice.invoiceNo}</div>
            <div style={{ marginTop: 6, fontWeight: 700 }}>Tanggal</div>
            <div>{fmtDateId(invoice.date)}</div>
            <div style={{ marginTop: 6, fontWeight: 700 }}>Jatuh Tempo</div>
            <div>{fmtDateId(invoice.dueDate)}</div>
          </div>
        </div>

        <div style={{ textAlign: 'center', marginBottom: 14 }}>
          <div style={{ fontSize: 18, fontWeight: 800, textDecoration: 'underline', textUnderlineOffset: 3 }}>{title}</div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12, marginBottom: 14 }}>
          <div style={{ border: '1px solid #d1d5db', padding: 10 }}>
            <Row label={isAr ? 'Customer / Outlet' : 'Supplier / Vendor'} value={invoice.partnerName || '-'} />
            <Row label="Referensi DO / PO" value={invoice.refDoOrPo || '-'} />
            <Row label="Status" value={String(invoice.status || '-')} />
          </div>
          <div style={{ border: '1px solid #d1d5db', padding: 10 }}>
            <Row label="Dibuat Oleh" value={invoice.createdBy || '-'} />
            <Row label="Tanggal Cetak" value={fmtDateId(new Date().toISOString().slice(0, 10))} />
            <Row label="Sisa Tagihan" value={fmtRupiah(remaining)} />
          </div>
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 12 }}>
          <thead>
            <tr>
              <Th>No</Th>
              <Th>Kode Barang</Th>
              <Th>Nama Barang</Th>
              <Th align="right">Qty</Th>
              <Th align="right">Harga Satuan</Th>
              <Th align="right">Subtotal</Th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, idx) => (
              <tr key={it.id} style={{ breakInside: 'avoid' }}>
                <Td>{idx + 1}</Td>
                <Td>{it.kodeBarang || '-'}</Td>
                <Td>{it.namaBarang || '-'}</Td>
                <Td align="right">{fmtNum(toNum(it.qty))}</Td>
                <Td align="right">{fmtRupiah(toNum(it.unitPrice))}</Td>
                <Td align="right">{fmtRupiah(toNum(it.subtotal))}</Td>
              </tr>
            ))}
            {items.length === 0 && <tr><Td colSpan={6}>Tidak ada item.</Td></tr>}
          </tbody>
          <tfoot>
            <tr>
              <Td colSpan={5} align="right"><b>Subtotal</b></Td>
              <Td align="right">{fmtRupiah(subtotal)}</Td>
            </tr>
            <tr>
              <Td colSpan={5} align="right"><b>Pajak ({fmtNum(toNum(invoice.taxRate))}%)</b></Td>
              <Td align="right">{fmtRupiah(taxAmount)}</Td>
            </tr>
            <tr>
              <Td colSpan={5} align="right"><b>Total</b></Td>
              <Td align="right"><b>{fmtRupiah(total)}</b></Td>
            </tr>
            <tr>
              <Td colSpan={5} align="right"><b>Dibayar</b></Td>
              <Td align="right">{fmtRupiah(paid)}</Td>
            </tr>
            <tr>
              <Td colSpan={5} align="right"><b>Sisa</b></Td>
              <Td align="right"><b>{fmtRupiah(remaining)}</b></Td>
            </tr>
          </tfoot>
        </table>

        {payments.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontWeight: 700, fontSize: 12, marginBottom: 6 }}>Riwayat Pelunasan</div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
              <thead>
                <tr><Th>No. Pembayaran</Th><Th>Tanggal</Th><Th>Metode</Th><Th align="right">Nominal</Th><Th>Catatan</Th></tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <Td>{p.paymentNo}</Td>
                    <Td>{fmtDateId(p.date)}</Td>
                    <Td>{p.method}</Td>
                    <Td align="right">{fmtRupiah(toNum(p.amount))}</Td>
                    <Td>{p.notes || '-'}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {invoice.notes && (
          <div style={{ border: '1px solid #d1d5db', padding: 10, fontSize: 12, marginBottom: 16 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Catatan</div>
            <div style={{ whiteSpace: 'pre-wrap' }}>{invoice.notes}</div>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, marginTop: 28, fontSize: 12 }}>
          <SignBox title="Dibuat Oleh" name={invoice.createdBy || '(............................)'} />
          <SignBox title={isAr ? 'Diterima Customer' : 'Diterima Supplier'} name={invoice.partnerName || '(............................)'} />
        </div>
      </div>

      <style>{`
        @page { size: A4 portrait; margin: 10mm; }
        @media print {
          html, body { background: #fff !important; }
          .no-print { display: none !important; }
          .print-sheet { box-shadow: none !important; margin: 0 !important; width: auto !important; min-height: auto !important; padding: 0 !important; }
        }
        thead { display: table-header-group; }
        tr { break-inside: avoid; }
      `}</style>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '140px 10px 1fr', gap: 4, marginBottom: 4 }}>
      <div style={{ color: '#374151' }}>{label}</div>
      <div>:</div>
      <div style={{ fontWeight: 600 }}>{value}</div>
    </div>
  );
}
function Th({ children, align }: { children: React.ReactNode; align?: 'left' | 'right' | 'center' }) {
  return <th style={{ border: '1px solid #9ca3af', padding: '6px', textAlign: align || 'left', background: '#f3f4f6' }}>{children}</th>;
}
function Td({ children, align, colSpan }: { children?: React.ReactNode; align?: 'left' | 'right' | 'center'; colSpan?: number }) {
  return <td colSpan={colSpan} style={{ border: '1px solid #d1d5db', padding: '6px', textAlign: align || 'left', verticalAlign: 'top' }}>{children ?? ''}</td>;
}
function SignBox({ title, name }: { title: string; name: string }) {
  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{ marginBottom: 64 }}>{title}</div>
      <div style={{ fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 }}>{name}</div>
    </div>
  );
}
