import { fatAccounts } from '../db/schema/warehouse';

export type StandardCoaItem = {
  code: string;
  name: string;
  category: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'COGS' | 'EXPENSE';
  parentCode?: string;
  normalBalance: 'DEBIT' | 'CREDIT';
};

// CoA standar bergaya Accurate Indonesia. Idempoten: kode yang sudah ada tidak ditimpa.
export const STANDARD_COA: StandardCoaItem[] = [
  { code: '1-1000', name: 'Kas', category: 'ASSET', normalBalance: 'DEBIT' },
  { code: '1-1010', name: 'Kas Kecil', category: 'ASSET', normalBalance: 'DEBIT' },
  { code: '1-1100', name: 'Bank', category: 'ASSET', normalBalance: 'DEBIT' },
  { code: '1-1200', name: 'Piutang Usaha', category: 'ASSET', normalBalance: 'DEBIT' },
  { code: '1-1300', name: 'Persediaan Barang Dagang', category: 'ASSET', normalBalance: 'DEBIT' },
  { code: '1-1400', name: 'Perlengkapan', category: 'ASSET', normalBalance: 'DEBIT' },
  { code: '1-1500', name: 'Sewa Dibayar di Muka', category: 'ASSET', normalBalance: 'DEBIT' },
  { code: '1-2000', name: 'Aset Tetap', category: 'ASSET', normalBalance: 'DEBIT' },
  { code: '1-2100', name: 'Akumulasi Penyusutan Aset Tetap', category: 'ASSET', normalBalance: 'CREDIT' },
  { code: '2-1000', name: 'Utang Usaha', category: 'LIABILITY', normalBalance: 'CREDIT' },
  { code: '2-1100', name: 'Utang Gaji', category: 'LIABILITY', normalBalance: 'CREDIT' },
  { code: '2-1200', name: 'Utang Pajak PPN', category: 'LIABILITY', normalBalance: 'CREDIT' },
  { code: '2-1300', name: 'Utang Pajak Penghasilan', category: 'LIABILITY', normalBalance: 'CREDIT' },
  { code: '2-2000', name: 'Pendapatan Diterima di Muka', category: 'LIABILITY', normalBalance: 'CREDIT' },
  { code: '3-1000', name: 'Modal Pemilik', category: 'EQUITY', normalBalance: 'CREDIT' },
  { code: '3-2000', name: 'Laba Ditahan', category: 'EQUITY', normalBalance: 'CREDIT' },
  { code: '3-3000', name: 'Laba/Rugi Tahun Berjalan', category: 'EQUITY', normalBalance: 'CREDIT' },
  { code: '4-1000', name: 'Penjualan', category: 'REVENUE', normalBalance: 'CREDIT' },
  { code: '4-1100', name: 'Pendapatan Jasa', category: 'REVENUE', normalBalance: 'CREDIT' },
  { code: '4-2000', name: 'Retur Penjualan', category: 'REVENUE', normalBalance: 'DEBIT' },
  { code: '4-2100', name: 'Diskon Penjualan', category: 'REVENUE', normalBalance: 'DEBIT' },
  { code: '4-3000', name: 'Pendapatan Lain-lain', category: 'REVENUE', normalBalance: 'CREDIT' },
  { code: '5-1000', name: 'Harga Pokok Penjualan', category: 'COGS', normalBalance: 'DEBIT' },
  { code: '5-1100', name: 'Biaya Angkut Pembelian', category: 'COGS', normalBalance: 'DEBIT' },
  { code: '6-1000', name: 'Beban Gaji', category: 'EXPENSE', normalBalance: 'DEBIT' },
  { code: '6-1100', name: 'Beban Sewa', category: 'EXPENSE', normalBalance: 'DEBIT' },
  { code: '6-1200', name: 'Beban Listrik & Air', category: 'EXPENSE', normalBalance: 'DEBIT' },
  { code: '6-1300', name: 'Beban Telepon & Internet', category: 'EXPENSE', normalBalance: 'DEBIT' },
  { code: '6-1400', name: 'Beban Transportasi', category: 'EXPENSE', normalBalance: 'DEBIT' },
  { code: '6-1500', name: 'Beban Perlengkapan', category: 'EXPENSE', normalBalance: 'DEBIT' },
  { code: '6-1600', name: 'Beban Penyusutan', category: 'EXPENSE', normalBalance: 'DEBIT' },
  { code: '6-1700', name: 'Beban Pemasaran', category: 'EXPENSE', normalBalance: 'DEBIT' },
  { code: '6-1800', name: 'Beban Administrasi', category: 'EXPENSE', normalBalance: 'DEBIT' },
  { code: '6-1900', name: 'Beban Pajak', category: 'EXPENSE', normalBalance: 'DEBIT' },
  { code: '6-2000', name: 'Beban Bunga', category: 'EXPENSE', normalBalance: 'DEBIT' },
  { code: '6-9000', name: 'Beban Lain-lain', category: 'EXPENSE', normalBalance: 'DEBIT' },
];

export async function seedFatCoa(db: any): Promise<{ inserted: number; total: number }> {
  let inserted = 0;
  for (const item of STANDARD_COA) {
    const result = await db
      .insert(fatAccounts)
      .values({
        code: item.code,
        name: item.name,
        category: item.category,
        parentCode: item.parentCode ?? null,
        normalBalance: item.normalBalance,
        isActive: true,
      })
      .onConflictDoNothing({ target: fatAccounts.code })
      .returning({ id: fatAccounts.id });
    inserted += result.length;
  }
  return { inserted, total: STANDARD_COA.length };
}
