import { notFound, redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';

import { getWarehouseDb } from '@/db';
import { pengajuanOrder } from '@/db/schema/warehouse';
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
  const mo = months[Math.max(0, Math.min(11, Number(m[2]) - 1))];
  return `${d} ${mo} ${m[1]}`;
}

function fmtRupiah(n: number): string {
  if (!Number.isFinite(n)) return 'Rp 0';
  return `Rp ${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
}

function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}

function statusLabel(status: string): string {
  const s = String(status || '').toUpperCase();
  const map: Record<string, string> = {
    PENDING_APPROVAL: 'Menunggu Persetujuan',
    APPROVED: 'Disetujui',
    REJECTED: 'Ditolak',
    ON_PROGRESS: 'On Progress',
    PARTIAL: 'Partial',
    COMPLETED: 'Selesai',
    CANCELLED: 'Dibatalkan',
  };
  return map[s] || s || '-';
}

export default async function ProcurementPrintPage({ params, searchParams }: PageProps) {
  const { entity: entityParam, id: idParam } = await params;
  const sp = await searchParams;
  const mode: 'lengkap' | 'tanpa-harga' = sp.mode === 'tanpa-harga' ? 'tanpa-harga' : 'lengkap';

  const session = await getSessionFromCookies().catch(() => null);
  if (!session) redirect(`/login?entity=EPIC&next=/procurement/print/${encodeURIComponent(entityParam)}/${encodeURIComponent(idParam)}`);

  let entity: 'EPIC' | 'GEA';
  try {
    entity = normalizeWarehouseEntity(entityParam);
  } catch {
    notFound();
  }
  if (!canAccessEntity(session, entity)) {
    redirect(entity === 'EPIC' ? '/gea' : '/epic');
  }

  const id = Number(idParam);
  if (!Number.isFinite(id) || id <= 0) notFound();

  const db = getWarehouseDb(entity);
  const rows = await db.select().from(pengajuanOrder).where(eq(pengajuanOrder.id, id)).limit(1);
  const row = rows[0];
  if (!row) notFound();

  const company = getCompanyProfile(entity);
  const docNo = formatDocumentNumber(entity, row.id, row.tanggalPengajuan);
  const qtyOrder = toNum(row.qtyOrder);
  const hargaSatuan = toNum(row.hargaSatuan);
  const totalNilai = toNum(row.totalNilai);
  const dpNominal = toNum(row.dpNominal);
  const sisaPembayaran = Math.max(0, Math.round((totalNilai - dpNominal + Number.EPSILON) * 100) / 100);
  const isAgreement = String(row.jenisDokumen || '').toUpperCase() === 'DENGAN_KESEPAKATAN';
  const title = isAgreement ? 'SURAT KESEPAKATAN' : 'PENGAJUAN ORDER / PURCHASE ORDER';
  const showPrice = mode === 'lengkap';
  const creatorName = row.approvedBy || session.namaLengkap || session.username;
  const approverName = row.approvedBy || '____________________';
  const pihakPertama = row.approvedBy || session.namaLengkap || company.legalName;

  return (
    <div style={{ background: '#f3f4f6', minHeight: '100vh', color: '#111827' }}>
      <PrintToolbar title={`${title} - ${row.noPoSupplier}`} mode={mode} />

      <div className="print-page" style={{ maxWidth: 900, margin: '18px auto 32px', background: '#fff', padding: '28px 32px 36px', boxShadow: '0 2px 14px rgba(0,0,0,0.08)' }}>
        {/* Kop Surat */}
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', borderBottom: '3px solid #111827', paddingBottom: 12, marginBottom: 6 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={company.logoPath} alt={company.legalName} style={{ width: 78, height: 78, objectFit: 'contain' }} />
          <div style={{ flex: 1, textAlign: 'center' }}>
            <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: 0.4, textTransform: 'uppercase' }}>{company.legalName}</div>
            <div style={{ fontSize: 11, marginTop: 4, lineHeight: 1.5, color: '#1f2937' }}>{company.address}</div>
            <div style={{ fontSize: 11, marginTop: 2, color: '#1f2937' }}>{company.city}</div>
            <div style={{ fontSize: 11, marginTop: 2, color: '#1f2937' }}>Email: {company.email} | Telp: {company.phone}</div>
          </div>
          <div style={{ width: 78 }} />
        </div>
        <div style={{ borderBottom: '1px solid #111827', marginBottom: 18 }} />

        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <div style={{ fontSize: 18, fontWeight: 800, textDecoration: 'underline', letterSpacing: 0.5 }}>{title}</div>
          <div style={{ fontSize: 12, marginTop: 6, color: '#374151' }}>Nomor: {docNo}</div>
        </div>

        <table style={{ width: '100%', fontSize: 12, marginBottom: 16, borderCollapse: 'collapse' }}>
          <tbody>
            <Row label="No" value={docNo} />
            <Row label="No PO / Referensi" value={row.noPoSupplier} />
            <Row label="Tanggal" value={fmtDateId(row.tanggalPengajuan)} />
            <Row label="Perihal" value={row.perihal || (isAgreement ? 'Kesepakatan Pengadaan/Produksi Barang' : 'Pengajuan Order Barang')} />
            <Row label="Status" value={statusLabel(String(row.status))} />
          </tbody>
        </table>

        {isAgreement ? (
          <div style={{ fontSize: 12, lineHeight: 1.8, marginBottom: 14, textAlign: 'justify' }}>
            <p style={{ margin: '0 0 10px 0' }}>Pada hari ini, tanggal {fmtDateId(row.tanggalPengajuan)}, yang bertanda tangan di bawah ini:</p>
            <table style={{ width: '100%', fontSize: 12, marginBottom: 10, borderCollapse: 'collapse' }}>
              <tbody>
                <Row label="Pihak Pertama" value={pihakPertama} />
                <Row label="Jabatan" value="Perwakilan Perusahaan / Pembuat Pengajuan" />
                <Row label="Perusahaan" value={company.legalName} />
              </tbody>
            </table>
            <p style={{ margin: '0 0 8px 0' }}>Selanjutnya disebut sebagai <strong>PIHAK PERTAMA</strong>.</p>
            <table style={{ width: '100%', fontSize: 12, marginBottom: 10, borderCollapse: 'collapse' }}>
              <tbody>
                <Row label="Pihak Kedua" value={row.pihakKeduaNama || row.supplier || '____________________'} />
                <Row label="Jabatan" value={row.pihakKeduaJabatan || '____________________'} />
                <Row label="Perusahaan/Vendor" value={row.supplier || '____________________'} />
              </tbody>
            </table>
            <p style={{ margin: '0 0 10px 0' }}>Selanjutnya disebut sebagai <strong>PIHAK KEDUA</strong>.</p>
            <p style={{ margin: 0 }}>Kedua belah pihak sepakat untuk mengadakan kerja sama pengadaan/produksi barang dengan rincian sebagai berikut:</p>
          </div>
        ) : (
          <div style={{ fontSize: 12, lineHeight: 1.8, marginBottom: 14 }}>
            <p style={{ margin: 0 }}>Dengan hormat, berikut kami sampaikan pengajuan order/pengadaan barang kepada <strong>{row.supplier || 'Vendor/Supplier'}</strong> dengan rincian sebagai berikut:</p>
          </div>
        )}

        {/* Tabel Barang */}
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 14 }}>
          <thead>
            <tr>
              <Th>No</Th>
              <Th>Kode Barang</Th>
              <Th>Nama Barang</Th>
              <Th align="right">Qty</Th>
              {showPrice && <Th align="right">Harga Satuan</Th>}
              {showPrice && <Th align="right">Total</Th>}
            </tr>
          </thead>
          <tbody>
            <tr>
              <Td>1</Td>
              <Td>{row.kodeBarang}</Td>
              <Td>{row.namaBarang || '-'}</Td>
              <Td align="right">{fmtNum(qtyOrder)}</Td>
              {showPrice && <Td align="right">{fmtRupiah(hargaSatuan)}</Td>}
              {showPrice && <Td align="right" strong>{fmtRupiah(totalNilai)}</Td>}
            </tr>
          </tbody>
          {showPrice && (
            <tfoot>
              <tr>
                <Td colSpan={5} align="right" strong>Total Nilai</Td>
                <Td align="right" strong>{fmtRupiah(totalNilai)}</Td>
              </tr>
            </tfoot>
          )}
        </table>

        {isAgreement && (
          <div style={{ fontSize: 12, lineHeight: 1.8, marginBottom: 14 }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>Ketentuan Kesepakatan:</div>
            <ol style={{ margin: 0, paddingLeft: 18 }}>
              {showPrice && <li>Total nilai pekerjaan/pengadaan sebesar <strong>{fmtRupiah(totalNilai)}</strong>.</li>}
              {showPrice && <li>Pembayaran dilakukan dengan DP/Uang Muka sebesar <strong>{fmtRupiah(dpNominal)}</strong> dan sisa pembayaran sebesar <strong>{fmtRupiah(sisaPembayaran)}</strong> (menyesuaikan kesepakatan).</li>}
              <li>Jangka waktu pengerjaan/pengiriman adalah <strong>{row.lamaPengerjaanHari ?? '____'} hari</strong> terhitung sejak kesepakatan/DP diterima.</li>
              {showPrice && <li>Apabila terjadi keterlambatan, PIHAK KEDUA bersedia dikenakan potongan denda sebesar <strong>{fmtRupiah(toNum(row.dendaPerUnit))}</strong> per unit per hari keterlambatan (atau sesuai kesepakatan para pihak).</li>}
              {!showPrice && <li>Ketentuan nominal harga/DP/denda tercantum pada dokumen versi lengkap.</li>}
              <li>Spesifikasi barang mengikuti kesepakatan kedua belah pihak (foto/contoh/sampel yang disetujui).</li>
              {row.catatanKesepakatan && <li>Catatan tambahan: {row.catatanKesepakatan}</li>}
            </ol>
          </div>
        )}

        {!isAgreement && (
          <div style={{ fontSize: 12, lineHeight: 1.8, marginBottom: 14 }}>
            <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
              <tbody>
                <Row label="Estimasi Tiba" value={row.estimasiTiba ? fmtDateId(row.estimasiTiba) : '-'} />
                <Row label="Catatan" value={row.catatan || '-'} />
              </tbody>
            </table>
          </div>
        )}

        {row.catatan && isAgreement && (
          <div style={{ fontSize: 12, marginBottom: 14 }}>
            <strong>Catatan:</strong> {row.catatan}
          </div>
        )}

        <div style={{ fontSize: 12, marginTop: 24, marginBottom: 10 }}>
          Demikian dokumen ini dibuat untuk dipergunakan sebagaimana mestinya.
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, marginTop: 28, fontSize: 12 }}>
          <div style={{ width: '42%', textAlign: 'center' }}>
            <div style={{ marginBottom: 70 }}>{isAgreement ? 'Pihak Pertama,' : 'Dibuat oleh,'}</div>
            <div style={{ fontWeight: 700, textDecoration: 'underline' }}>{isAgreement ? pihakPertama : creatorName}</div>
            <div style={{ color: '#4b5563', marginTop: 2 }}>{isAgreement ? company.legalName : 'Pemohon / Staff Gudang'}</div>
          </div>
          <div style={{ width: '42%', textAlign: 'center' }}>
            <div style={{ marginBottom: 70 }}>{isAgreement ? 'Pihak Kedua,' : 'Disetujui oleh,'}</div>
            <div style={{ fontWeight: 700, textDecoration: 'underline' }}>{isAgreement ? (row.pihakKeduaNama || row.supplier || '____________________') : approverName}</div>
            <div style={{ color: '#4b5563', marginTop: 2 }}>{isAgreement ? (row.pihakKeduaJabatan || 'Vendor/Supplier') : 'SPV / Supervisor / HOD'}</div>
          </div>
        </div>

        <div style={{ marginTop: 26, fontSize: 10, color: '#6b7280', borderTop: '1px solid #e5e7eb', paddingTop: 8, display: 'flex', justifyContent: 'space-between', gap: 10 }}>
          <span>Dokumen dicetak dari sistem WMS - {company.legalName}</span>
          <span>{docNo}</span>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <tr>
      <td style={{ width: 170, padding: '3px 8px 3px 0', verticalAlign: 'top' }}>{label}</td>
      <td style={{ width: 14, padding: '3px 0', verticalAlign: 'top' }}>:</td>
      <td style={{ padding: '3px 0', verticalAlign: 'top', fontWeight: 500 }}>{value}</td>
    </tr>
  );
}

function Th({ children, align }: { children: React.ReactNode; align?: 'left' | 'right' | 'center' }) {
  return <th style={{ border: '1px solid #374151', padding: '8px 8px', textAlign: align || 'left', background: '#f9fafb', fontWeight: 700 }}>{children}</th>;
}

function Td({ children, align, strong, colSpan }: { children: React.ReactNode; align?: 'left' | 'right' | 'center'; strong?: boolean; colSpan?: number }) {
  return <td colSpan={colSpan} style={{ border: '1px solid #374151', padding: '8px 8px', textAlign: align || 'left', fontWeight: strong ? 700 : 400, verticalAlign: 'top' }}>{children}</td>;
}
