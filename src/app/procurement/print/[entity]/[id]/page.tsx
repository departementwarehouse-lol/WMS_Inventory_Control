import { notFound, redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';

import { getWarehouseDb } from '@/db';
import { pengajuanOrder, pengajuanOrderItems } from '@/db/schema/warehouse';
import { canAccessEntity } from '@/lib/auth';
import { getCompanyProfile, formatDocumentNumber } from '@/lib/company-profile';
import { normalizeWarehouseEntity } from '@/lib/entity';
import { getSessionFromCookies } from '@/lib/server-auth';
import PrintToolbar from './PrintToolbar';

type PageProps = {
  params: Promise<{ entity: string; id: string }>;
  searchParams: Promise<{ mode?: string }>;
};

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function fmtDateId(iso: string | null | undefined): string {
  if (!iso) return '-';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(iso);
  const months = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
  const d = Number(m[3]);
  const mo = months[Number(m[2]) - 1] || m[2];
  return `${d} ${mo} ${m[1]}`;
}

function fmtRupiah(value: number): string {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number.isFinite(value) ? value : 0);
}
function fmtQty(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}

export default async function ProcurementPrintPage({ params, searchParams }: PageProps) {
  const { entity: entityParam, id: idParam } = await params;
  const sp = await searchParams;
  const entity = normalizeWarehouseEntity(entityParam);
  if (!entity) notFound();

  const session = await getSessionFromCookies();
  if (!session) redirect(`/login?entity=${entity}`);
  if (!canAccessEntity(session, entity)) redirect('/login?error=Anda%20tidak%20memiliki%20akses%20ke%20entity%20ini');

  const id = Number(idParam);
  if (!Number.isFinite(id)) notFound();

  const db = getWarehouseDb(entity);
  const rows = await db.select().from(pengajuanOrder).where(eq(pengajuanOrder.id, id)).limit(1);
  const row = rows[0];
  if (!row) notFound();

  const itemRows = await db.select().from(pengajuanOrderItems).where(eq(pengajuanOrderItems.pengajuanId, row.id));
  const items = itemRows.length > 0 ? itemRows : [{
    id: 0,
    pengajuanId: row.id,
    kodeBarang: row.kodeBarang,
    namaBarang: row.namaBarang,
    qtyOrder: row.qtyOrder,
    qtyTerealisasi: row.qtyTerealisasi,
    hargaSatuan: row.hargaSatuan,
    totalNilai: row.totalNilai,
  }];

  const profile = getCompanyProfile(entity);
  const mode = sp.mode === 'tanpa-harga' ? 'tanpa-harga' : 'lengkap';
  const hidePrice = mode === 'tanpa-harga';
  const displayNo = row.noPoSupplier && /\/(EPIC|GEA)-(PR|SK)\/WRH\//.test(row.noPoSupplier)
    ? row.noPoSupplier
    : formatDocumentNumber(entity, row.id, row.tanggalPengajuan, row.jenisDokumen);
  const title = row.jenisDokumen === 'DENGAN_KESEPAKATAN' ? 'SURAT KESEPAKATAN PENGADAAN' : 'PENGAJUAN INTERNAL (PR)';
  const totalQty = items.reduce((a, it) => a + toNum(it.qtyOrder), 0);
  const totalNilai = items.reduce((a, it) => a + toNum(it.totalNilai), 0);
  const dp = toNum(row.dpNominal);
  const sisa = Math.max(0, totalNilai - dp);
  const hideMoney = (n: number) => (hidePrice ? '-' : fmtRupiah(n));

  return (
    <div style={{ background: '#f3f4f6', minHeight: '100vh', padding: '16px 0 40px', color: '#111827' }}>
      <PrintToolbar title={`${title} - ${row.noPoSupplier}`} mode={mode} />

      <div className="print-sheet" style={{ width: '210mm', minHeight: '297mm', margin: '0 auto', background: '#fff', boxShadow: '0 8px 30px rgba(0,0,0,0.12)', padding: '14mm 14mm 16mm', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', borderBottom: '2px solid #111827', paddingBottom: 10, marginBottom: 14 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={profile.logoPath} alt={profile.shortName} style={{ width: 72, height: 72, objectFit: 'contain' }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: 0.2 }}>{profile.legalName}</div>
            <div style={{ fontSize: 11, lineHeight: 1.5, marginTop: 4, whiteSpace: 'pre-line' }}>{profile.address}</div>
            <div style={{ fontSize: 11, lineHeight: 1.5 }}>{profile.city}</div>
            <div style={{ fontSize: 11, lineHeight: 1.5 }}>Telp: {profile.phone}  |  Email: {profile.email}</div>
          </div>
          <div style={{ textAlign: 'right', fontSize: 11, minWidth: 170 }}>
            <div style={{ fontWeight: 700 }}>Dokumen</div>
            <div>{displayNo}</div>
            <div style={{ marginTop: 6, fontWeight: 700 }}>Tanggal</div>
            <div>{fmtDateId(row.tanggalPengajuan)}</div>
          </div>
        </div>

        <div style={{ textAlign: 'center', marginBottom: 14 }}>
          <div style={{ fontSize: 18, fontWeight: 800, textDecoration: 'underline', textUnderlineOffset: 3 }}>{title}</div>
          <div style={{ fontSize: 11, marginTop: 4 }}>No: {displayNo}</div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12, marginBottom: 14 }}>
          <div style={{ border: '1px solid #d1d5db', padding: 10 }}>
            <Row label="No Dokumen" value={displayNo} />
            <Row label="Tanggal" value={fmtDateId(row.tanggalPengajuan)} />
            <Row label="Perihal" value={row.perihal || '-'} />
            <Row label="Status" value={String(row.status || '-')} />
          </div>
          <div style={{ border: '1px solid #d1d5db', padding: 10 }}>
            <Row label="Pihak Pertama" value={profile.legalName} />
            <Row label="Supplier / Pihak Terkait" value={row.supplier || '-'} />
            <Row label="Pihak Kedua" value={row.pihakKeduaNama || '-'} />
            <Row label="Jabatan" value={row.pihakKeduaJabatan || '-'} />
          </div>
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 12 }}>
          <thead>
            <tr>
              <Th>No</Th>
              <Th>Kode Barang</Th>
              <Th>Nama Barang</Th>
              <Th align="right">Qty</Th>
              {!hidePrice && <Th align="right">Harga Satuan</Th>}
              {!hidePrice && <Th align="right">Total</Th>}
            </tr>
          </thead>
          <tbody>
            {items.map((it, idx) => (
              <tr key={it.id || `${it.kodeBarang}-${idx}`} style={{ breakInside: 'avoid' }}>
                <Td>{idx + 1}</Td>
                <Td>{it.kodeBarang}</Td>
                <Td>{it.namaBarang || '-'}</Td>
                <Td align="right">{fmtQty(toNum(it.qtyOrder))}</Td>
                {!hidePrice && <Td align="right">{fmtRupiah(toNum(it.hargaSatuan))}</Td>}
                {!hidePrice && <Td align="right">{fmtRupiah(toNum(it.totalNilai))}</Td>}
              </tr>
            ))}
          </tbody>
          {!hidePrice && (
            <tfoot>
              <tr>
                <Td colSpan={3} align="right"><b>Total</b></Td>
                <Td align="right"><b>{fmtQty(totalQty)}</b></Td>
                <Td />
                <Td align="right"><b>{fmtRupiah(totalNilai)}</b></Td>
              </tr>
            </tfoot>
          )}
          {hidePrice && (
            <tfoot>
              <tr>
                <Td colSpan={3} align="right"><b>Total Qty</b></Td>
                <Td align="right"><b>{fmtQty(totalQty)}</b></Td>
              </tr>
            </tfoot>
          )}
        </table>

        <div style={{ display: 'grid', gridTemplateColumns: hidePrice ? '1fr' : '1fr 1fr', gap: 10, marginBottom: 14 }}>
          <div style={{ border: '1px solid #d1d5db', padding: 10, fontSize: 12 }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>Keterangan</div>
            <div style={{ minHeight: 40, whiteSpace: 'pre-wrap' }}>{row.catatan || row.catatanKesepakatan || '-'}</div>
            {row.estimasiTiba && <div style={{ marginTop: 8 }}><b>Estimasi Tiba/Selesai:</b> {fmtDateId(row.estimasiTiba)}</div>}
            {row.lamaPengerjaanHari !== null && row.lamaPengerjaanHari !== undefined && <div style={{ marginTop: 4 }}><b>Lama Pengerjaan:</b> {row.lamaPengerjaanHari} hari</div>}
          </div>
          {!hidePrice && (
            <div style={{ border: '1px solid #d1d5db', padding: 10, fontSize: 12 }}>
              <Row label="Total Nilai" value={hideMoney(totalNilai)} />
              <Row label="DP" value={hideMoney(dp)} />
              <Row label="Sisa Pembayaran" value={hideMoney(sisa)} />
              <Row label="Denda / Keterlambatan" value={hideMoney(toNum(row.dendaPerUnit))} />
            </div>
          )}
        </div>

        <div style={{ fontSize: 11, color: '#374151', marginBottom: 18, lineHeight: 1.5 }}>
          Dokumen ini dicetak dari sistem WMS {profile.shortName}. {hidePrice ? 'Versi ini tanpa nominal harga (untuk pihak produksi/vendor).' : 'Versi ini memuat nominal harga (untuk internal/approval).'}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, marginTop: 28, fontSize: 12 }}>
          <SignBox title="Pihak Pertama" name={profile.legalName} />
          <SignBox title="Pihak Kedua" name={row.pihakKeduaNama || row.supplier || '(............................)'} />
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
    <div style={{ display: 'grid', gridTemplateColumns: '130px 10px 1fr', gap: 4, marginBottom: 4 }}>
      <div style={{ color: '#374151' }}>{label}</div>
      <div>:</div>
      <div style={{ fontWeight: 600 }}>{value}</div>
    </div>
  );
}

function Th({ children, align }: { children: React.ReactNode; align?: 'left' | 'right' | 'center' }) {
  return <th style={{ border: '1px solid #9ca3af', padding: '6px 6px', textAlign: align || 'left', background: '#f3f4f6' }}>{children}</th>;
}
function Td({ children, align, colSpan }: { children?: React.ReactNode; align?: 'left' | 'right' | 'center'; colSpan?: number }) {
  return <td colSpan={colSpan} style={{ border: '1px solid #d1d5db', padding: '6px 6px', textAlign: align || 'left', verticalAlign: 'top' }}>{children ?? ''}</td>;
}
function SignBox({ title, name }: { title: string; name: string }) {
  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{ marginBottom: 64 }}>{title}</div>
      <div style={{ fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 }}>{name}</div>
    </div>
  );
}
